import { existsSync, renameSync } from "node:fs";
import path from "node:path";
import { runShellCommand } from "../shell-run.js";
import { ROLE, STAGE_META } from "../constants.js";
import { appendEvent, loadState, nextDefectId, nextEvidenceId, requirementFile, resolveRequirementId, withState } from "../store.js";
import { withStateLock } from "../state-lock.js";
import { atomicWrite, ensureDir, nowIso, safeFilePart, sha256, shortId, truncate } from "../util.js";
import { codeFingerprint, codeHead, createBranch, currentBranch, git, head, isGitRepo, isWorkingTreeClean } from "../git.js";
import { verifyBranchBlocker } from "../flow-gates.js";
import { assertLeadSession, assertRole, assertStage } from "./common.js";
import { missingRequiredCommands, validateVerificationCommand, validateVerificationCommandIssues, validateVerificationCommandsIssues } from "../config-check.js";
import { probeConfiguredCommands } from "../command-probe.js";
import { nfrEvidenceIndicatorsFor } from "../gates.js";
import { tcIdMatches } from "../test-tc-map.js";
import { currentDesignRevision, designBindingForState, hasDesignArtifacts, recordImplementationInput } from "../design-revisions.js";
import { parseEvidenceText } from "../evidence-adapters.js";
import { parseNfrMeasurementResult, summarizeNfrMeasurement } from "../nfr-measurement.js";
import { applicableNfrRequirements, defectAffectedNfrIds, defectNfrEvidenceBlockers, nfrPlanForState } from "../nfr-evidence.js";
import { riskDomainForCategory } from "../nfr-domains.js";
import { evidenceActorFor } from "../evidence-model.js";
import { baselineCasesFromParsed, failureSignature } from "../test-determinism.js";
import { redactSecrets } from "../redact.js";
import { computeChangeFingerprints } from "../change-fingerprint.js";
import { deferredTargetExists, makeDeferredRecord, mergeDeferredDeclarations, syncDeferredBaseline, validateDeferredDeclarations } from "../baseline-policy.js";
import { hotfixEntryBlockers } from "../hotfix.js";
import { escalationAcceptsAnyKey } from "../escalation-match.js";
import { captureRunState, buildCommandIntegrity } from "../evidence-integrity.js";
import { parseContractResultLines } from "../contract-runtime.js";
import { analyzeSmokeLog } from "../smoke.js";
import { syncEvidenceRefreshRequests } from "../external-evidence.js";
import { isWorkflowV2 } from "../workflow-version.js";
import { changeFingerprintMode, slotContextForState, slotDependencies, slotOfEvidenceKind, stateChangeClassOptions } from "../slot-matrix.js";
import { batchGlobalState, batchOfDefect, closeBatchIfDone, closeReworkBatchIfDone, collectChangeBatches, joinableDefectBatch, openOrJoinBatch, recordBatchGlobalEvidence, recordDefectEvidence, executionPathHitText } from "../change-batch.js";
import { effectivePolicy } from "../policy.js";
import { captureCodeSnapshot, deriveDefectImpact, loadDefectSnapshot, saveDefectSnapshot } from "../defect-impact.js";
async function runShell(command, cwd, timeoutMs = 20 * 60 * 1000) {
    return runShellCommand(command, cwd, timeoutMs);
}
export const BASELINE_COMMAND_NAMES = [
    "build",
    "unit",
    "functional"
];
export function baselineCommandNames(commands) {
    return BASELINE_COMMAND_NAMES.filter((name)=>typeof commands[name] === "string" && commands[name].trim().length > 0);
}
function appendEventForProbe(controlDir, id, actor, state, result) {
    appendEvent(controlDir, id, {
        at: result.at,
        actor,
        action: "command.probe",
        stage: state.stage,
        revision: state.revision,
        detail: {
            slot: result.slot ?? null,
            executable: result.command,
            resolvedPath: result.resolvedPath ?? null,
            result: result.probe,
            version: result.version ?? null,
            cached: result.cached === true
        }
    });
}
export function formatTarget(target) {
    const value = String(target ?? "").trim();
    if (!value) throw new Error("targeted 的每个测试目标都不能为空。");
    if (/[\r\n\0]/.test(value)) {
        throw new Error(`测试目标包含非法控制字符：${JSON.stringify(value)}`);
    }
    if (value.length > 512) {
        throw new Error(`测试目标过长（>512 字符）：${JSON.stringify(value.slice(0, 40))}…`);
    }
    if (value.startsWith("-")) {
        throw new Error(`测试目标不能以 - 开头（防参数注入）：${JSON.stringify(value)}`);
    }
    if (/^[A-Za-z0-9_./:@\\-]+$/.test(value)) return value;
    if (/["'%^&|<>()`$;!*?{}\[\]]/.test(value)) {
        throw new Error(`测试目标包含不安全的 shell 字符：${JSON.stringify(value)}。请只传测试路径/名称。`);
    }
    return `"${value}"`;
}
export function assertSafeSynthesizedCommand(command, cwd) {
    const errors = validateVerificationCommand("targeted", command, cwd);
    if (errors.length > 0) {
        throw new Error(`targeted 合成命令复检未通过：\n- ${errors.join("\n- ")}`);
    }
}
export function applyTargets(command, targets, cwd) {
    if (targets.length === 0) {
        throw new Error("scope=targeted 需要非空的 targets（受影响测试路径/名称）。");
    }
    const renderedTargets = [];
    const targetErrors = [];
    for (const target of targets){
        try {
            renderedTargets.push(formatTarget(target));
        } catch (error) {
            targetErrors.push(error.message);
        }
    }
    if (targetErrors.length > 0) {
        throw new Error(`targeted 的测试目标存在 ${targetErrors.length} 个非法/不安全项：\n- ${targetErrors.join("\n- ")}`);
    }
    const rendered = renderedTargets.join(" ");
    const synthesized = command.includes("{targets}") ? command.split("{targets}").join(rendered) : `${command} ${rendered}`;
    assertSafeSynthesizedCommand(synthesized, cwd ?? process.cwd());
    return synthesized;
}
function buildLogText(plan, cwd, baseline, result) {
    return [
        `# ${plan.kind}`,
        `command: ${plan.command}`,
        `cwd: ${cwd}`,
        `scope: ${plan.scope ?? "(未标注)"}`,
        ...plan.targeted ? [
            `targets: ${(plan.targets ?? []).join(" ")}`
        ] : [],
        ...plan.defectId ? [
            `defectId: ${plan.defectId}`
        ] : [],
        ...plan.phase ? [
            `phase: ${plan.phase}`
        ] : [],
        ...plan.attempt !== undefined ? [
            `attempt: ${plan.attempt}`
        ] : [],
        ...plan.rerunReason ? [
            `rerunReason: ${plan.rerunReason}`
        ] : [],
        ...plan.rerunCategory ? [
            `rerunCategory: ${plan.rerunCategory}`
        ] : [],
        `exitCode: ${result.exitCode}`,
        `durationMs: ${result.durationMs}`,
        `baseline: ${baseline}`,
        "",
        "## stdout",
        result.stdout,
        "",
        "## stderr",
        result.stderr
    ].join("\n");
}
async function executeCommandPlans(controlDir, id, codeDir, plans, baseline, runState) {
    const cache = new Map();
    const integrityCache = new Map();
    const executed = [];
    for (const plan of plans){
        let result = cache.get(plan.command);
        if (!result) {
            const before = runState ? captureRunState(runState) : undefined;
            result = await runShell(plan.command, codeDir);
            const after = runState ? captureRunState(runState) : undefined;
            if (runState && before && after) {
                integrityCache.set(plan.command, buildCommandIntegrity(runState, before, after));
            }
            cache.set(plan.command, result);
        }
        const integrity = integrityCache.get(plan.command);
        let logText = buildLogText(plan, codeDir, baseline, result);
        if (integrity) {
            logText += [
                "",
                `beforeFingerprint: ${integrity.before.fingerprint}`,
                `afterFingerprint: ${integrity.after.fingerprint}`,
                `beforeHead: ${integrity.before.head}`,
                `afterHead: ${integrity.after.head}`,
                `stable: ${integrity.stable}`,
                `workspaceMutation: ${integrity.mutation.classification}${integrity.mutation.files.length ? ` (${integrity.mutation.files.join(", ")})` : ""}`
            ].join("\n");
        }
        const contractResults = parseContractResultLines(`${result.stdout}\n${result.stderr}`);
        const candidatePath = requirementFile(controlDir, id, `evidence/.pending-${Date.now()}-${shortId(8)}-${safeFilePart(plan.kind)}.log`);
        atomicWrite(candidatePath, logText);
        executed.push({
            plan,
            exitCode: result.exitCode,
            durationMs: result.durationMs,
            stdout: result.stdout,
            stderr: result.stderr,
            logText,
            candidatePath,
            ...integrity ? {
                integrity
            } : {},
            ...contractResults.length > 0 ? {
                contractResults
            } : {}
        });
    }
    return executed;
}
function changeFingerprintsOf(state) {
    try {
        return computeChangeFingerprints(state.codeDir, state.baseCommit, stateChangeClassOptions(state));
    } catch  {
        return {
            behavior: "",
            test: "",
            doc: "",
            rulesDigest: "",
            classifierVersion: ""
        };
    }
}
function verificationSnapshot(state, baseOverride) {
    if (changeFingerprintMode(state) === "slots") {
        const base = baseOverride ?? state.baseCommit;
        try {
            const fp = computeChangeFingerprints(state.codeDir, base, stateChangeClassOptions(state));
            return sha256(JSON.stringify({
                behavior: fp.behavior,
                test: fp.test
            }));
        } catch  {
            return "";
        }
    }
    return baseOverride ? codeFingerprint(state.codeDir, baseOverride) : state.baseCommit ? codeFingerprint(state.codeDir, state.baseCommit) : codeFingerprint(state.codeDir);
}
function finalizeEvidence(state, executed, fingerprint, baseline, fingerprints, options = {}) {
    const fp = fingerprints ?? changeFingerprintsOf(state);
    const results = [];
    const binding = designBindingForState(state);
    for (const item of executed){
        const id = nextEvidenceId(state);
        const gitContext = gitContextOf(state);
        const finalPath = requirementFile(state.controlDir, state.id, `evidence/${id}-${item.plan.kind}.log`);
        ensureDir(path.dirname(finalPath));
        try {
            if (existsSync(item.candidatePath)) renameSync(item.candidatePath, finalPath);
            else atomicWrite(finalPath, item.logText);
        } catch  {
            atomicWrite(finalPath, item.logText);
        }
        const output = `${item.stdout}\n${item.stderr}`;
        const format = state.config.evidenceFormats?.[item.plan.kind] ?? state.config.evidenceFormat ?? options.evidenceFormat ?? "auto";
        const parsed = parseEvidenceText(output, format);
        let parsedSummary;
        let parsedPath;
        if (parsed) {
            const relative = `evidence/${id}-parsed.json`;
            const target = requirementFile(state.controlDir, state.id, relative);
            const cases = parsed.cases.length > 100 ? [
                ...parsed.cases.slice(0, 50),
                ...parsed.cases.slice(-50)
            ] : parsed.cases;
            const summary = {
                ...parsed,
                cases,
                ...parsed.cases.length > 100 ? {
                    truncated: true
                } : {}
            };
            atomicWrite(target, redactSecrets(JSON.stringify(parsed, null, 2)));
            parsedSummary = summary;
            parsedPath = relative;
        }
        const isNfr = item.plan.kind === "nfr" || item.plan.kind === "environment";
        const nfrPayload = {};
        if (isNfr && /"nfrId"\s*:/.test(output)) {
            const measurementParse = parseNfrMeasurementResult(output);
            if (measurementParse.result && measurementParse.errors.length === 0) {
                const result = measurementParse.result;
                const rawRelative = `evidence/${id}-nfr.json`;
                const rawTarget = requirementFile(state.controlDir, state.id, rawRelative);
                const rawText = redactSecrets(JSON.stringify({
                    ...result,
                    ...result.samples ? {
                        samples: result.samples
                    } : {}
                }, null, 2));
                atomicWrite(rawTarget, rawText);
                const plan = nfrPlanForState(state);
                const planRow = plan.byNfrId[result.nfrId];
                const planHash = plan.planHashByNfrId[result.nfrId];
                nfrPayload.measurement = summarizeNfrMeasurement(result, {
                    ...planHash ? {
                        planHash
                    } : {},
                    rawPath: rawRelative,
                    rawHash: sha256(rawText)
                });
                nfrPayload.nfrIds = [
                    result.nfrId
                ];
                nfrPayload.scenario = result.scenario;
                nfrPayload.environmentHash = result.environmentHash;
                nfrPayload.environment = {
                    os: process.platform,
                    arch: process.arch,
                    runtime: "node",
                    runtimeVersion: process.version,
                    ...result.scriptHash ? {
                        scriptHash: result.scriptHash
                    } : {},
                    network: "unknown",
                    summary: result.tool ?? "nfr-measurement"
                };
                const domain = planRow?.riskDomain;
                if (domain) nfrPayload.domain = domain;
            }
        }
        state.evidence.push({
            id,
            kind: item.plan.kind,
            command: item.plan.command,
            exitCode: item.exitCode,
            durationMs: item.durationMs,
            at: nowIso(),
            logPath: finalPath,
            logHash: sha256(item.logText),
            fingerprint,
            baseline,
            summary: truncate(redactSecrets(`exit=${item.exitCode} ${item.stdout.slice(-500)} ${item.stderr.slice(-500)}`), 1200),
            purpose: [
                "build",
                "unit",
                "functional",
                "test",
                "lint",
                "nfr",
                "smoke",
                "targeted",
                "environment",
                "mutation"
            ].includes(item.plan.kind) ? item.plan.kind : item.plan.scope === "targeted" ? "targeted" : "functional",
            ...options.phase ? {
                phase: options.phase
            } : {},
            ...item.plan.scope ? {
                scope: item.plan.scope
            } : {},
            ...item.plan.targeted ? {
                targets: [
                    ...new Set(item.plan.targets ?? [])
                ]
            } : {},
            ...item.plan.defectId ? {
                defectId: item.plan.defectId,
                defectIds: [
                    item.plan.defectId
                ]
            } : {},
            ...options.runBy ? {
                runBy: options.runBy,
                execution: {
                    stage: state.stage,
                    commandSlot: item.plan.kind,
                    source: baseline ? "baseline" : "req_verify",
                    ...options.runBy.sessionID ? {
                        sessionID: options.runBy.sessionID
                    } : {},
                    ...item.plan.attempt !== undefined ? {
                        attempt: item.plan.attempt
                    } : {},
                    ...item.plan.rerunReason ? {
                        rerunReason: item.plan.rerunReason
                    } : {}
                }
            } : {},
            ...parsedSummary ? {
                parsedSummary,
                parsedPath
            } : {},
            ...item.plan.attempt !== undefined ? {
                attempt: item.plan.attempt
            } : {},
            ...item.plan.rerunReason ? {
                rerunReason: item.plan.rerunReason
            } : {},
            ...item.plan.rerunCategory ? {
                rerunCategory: item.plan.rerunCategory
            } : {},
            ...item.plan.flaky !== undefined ? {
                flaky: item.plan.flaky
            } : {},
            ...item.plan.flakyCause ? {
                flakyCause: item.plan.flakyCause
            } : {},
            ...binding,
            ...nfrPayload,
            ...gitContext.gitHead ? {
                gitHead: gitContext.gitHead
            } : {},
            ...gitContext.gitBranch ? {
                gitBranch: gitContext.gitBranch
            } : {},
            ...gitContext.dirty !== undefined ? {
                dirty: gitContext.dirty
            } : {},
            ...item.integrity ? {
                beforeFingerprint: item.integrity.before.fingerprint,
                afterFingerprint: item.integrity.after.fingerprint,
                beforeHead: item.integrity.before.head,
                afterHead: item.integrity.after.head,
                beforeDirty: item.integrity.before.dirty,
                afterDirty: item.integrity.after.dirty,
                stable: item.integrity.stable,
                workspaceMutation: item.integrity.mutation
            } : {},
            ...item.contractResults ? {
                contractResults: item.contractResults
            } : {},
            ...item.plan.kind === "smoke" ? (()=>{
                const analysis = analyzeSmokeLog(output);
                return {
                    smoke: {
                        ...analysis.pageUrl ? {
                            pageUrl: analysis.pageUrl
                        } : {},
                        ...analysis.htmlHash ? {
                            htmlHash: analysis.htmlHash
                        } : {},
                        ...analysis.htmlBytes !== undefined ? {
                            htmlBytes: analysis.htmlBytes
                        } : {},
                        ...analysis.assetsRecomputed ? {
                            assetsRecomputed: analysis.assetsRecomputed
                        } : {},
                        ...analysis.assetsAsserted ? {
                            assetsAsserted: analysis.assetsAsserted
                        } : {},
                        ...analysis.uiAssertions ? {
                            uiAssertions: analysis.uiAssertions.map((entry)=>({
                                    id: entry.id,
                                    selector: entry.selector,
                                    visible: entry.visible,
                                    action: entry.action,
                                    state: entry.state,
                                    result: entry.result
                                }))
                        } : {},
                        ...analysis.viewport ? {
                            viewport: analysis.viewport
                        } : {},
                        ...analysis.interactions ? {
                            interactions: analysis.interactions
                        } : {}
                    }
                };
            })() : {},
            slot: slotOfEvidenceKind(item.plan.kind, item.plan.scope),
            ...fp.behavior ? {
                fingerprints: {
                    behavior: fp.behavior,
                    test: fp.test,
                    doc: fp.doc,
                    rulesDigest: fp.rulesDigest
                },
                changeClassVersion: fp.classifierVersion
            } : {}
        });
        state.codeFingerprint = fingerprint;
        results.push({
            id,
            name: item.plan.kind,
            exitCode: item.exitCode,
            command: item.plan.command
        });
    }
    return results;
}
function discardCandidates(executed) {
    for (const item of executed){
        try {
            if (!existsSync(item.candidatePath)) continue;
            const dir = path.dirname(item.candidatePath);
            const name = path.basename(item.candidatePath).replace(/^\.pending-/, "discarded-");
            renameSync(item.candidatePath, path.join(dir, name));
        } catch  {}
    }
}
function commandChangedError(what) {
    return new Error(`[ERR-EVID-005] 验证期间${what}发生变化，本次证据已丢弃，请重新运行验证命令。`);
}
export async function startDevelopment(controlDir, context, input) {
    assertRole(context, [
        ROLE.developer,
        ROLE.lead
    ]);
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    const pre = await withStateLock(controlDir, id, ()=>{
        const state = loadState(controlDir, id);
        if (context.agent === ROLE.lead) assertLeadSession(state, context);
        assertStage(state, [
            "development"
        ]);
        if (!isGitRepo(state.codeDir)) {
            throw new Error(`代码目录不是 git 仓库：${state.codeDir}（需求创建时未初始化，请重新创建需求或手动 git init）`);
        }
        if (state.developmentStartedAt) {
            return {
                kind: "already",
                text: [
                    `开发已经开始：${state.developmentStartedAt}`,
                    `- 分支：${state.branch}`,
                    `- base：${state.baseCommit}`,
                    "如需重新记录基线，请先确认当前状态。"
                ].join("\n")
            };
        }
        if (!isWorkingTreeClean(state.codeDir)) {
            throw new Error("工作区不干净。请先提交或清理未提交改动，再开始开发。");
        }
        if (state.designConsistencyMode === "enforced" && state.type !== "hotfix" && [
            "clarification",
            "design-p1",
            "design-p2",
            "simple-design"
        ].some((kind)=>Boolean(state.artifacts?.[kind]))) {
            const current = currentDesignRevision(state);
            if (!current.revision) {
                throw new Error("[ERR-DES-052] 缺少生效设计版本（DesignRevision）：请先提交设计交付件（clarification/design-p1/design-p2/simple-design），再调用 req_dev_start。");
            }
            if (!current.matches) {
                throw new Error(`[ERR-DES-052] 设计交付件已在磁盘上变化，与生效设计版本 ${current.revision.id} 的哈希不一致；禁止手改设计，请通过交付件提交/变更流程更新设计。`);
            }
        }
        if (state.type === "hotfix") {
            const hotfixBlockers = hotfixEntryBlockers(state);
            if (hotfixBlockers.length > 0) {
                throw new Error(`热修最小入口包未满足，未运行基线、未开始开发：\n- ${hotfixBlockers.join("\n- ")}`);
            }
        }
        const missing = missingRequiredCommands(state.config.commands);
        const configIssues = validateVerificationCommandsIssues(state.config.commands, state.codeDir);
        const configErrors = configIssues.filter((entry)=>entry.severity === "error").map((entry)=>entry.message);
        const configWarnings = configIssues.filter((entry)=>entry.severity === "warning").map((entry)=>entry.message);
        if (missing.length > 0 || configErrors.length > 0) {
            throw new Error(`验证配置自检未通过：\n- ${[
                ...missing,
                ...configErrors,
                ...configWarnings
            ].join("\n- ")}`);
        }
        let baseCommit = state.baseCommit;
        if (!baseCommit) {
            baseCommit = head(state.codeDir);
            if (state.branch) createBranch(state.codeDir, state.branch);
        } else if (state.branch && currentBranch(state.codeDir) !== state.branch) {
            git(state.codeDir, [
                "checkout",
                state.branch
            ]);
        }
        const mergedDeclarations = mergeDeferredDeclarations(state, input.deferredBaselineCommands);
        const declarationCheck = validateDeferredDeclarations(state, mergedDeclarations);
        if (!declarationCheck.ok) {
            throw new Error(`基线后置声明非法，未运行基线、未开始开发：\n- ${declarationCheck.issues.join("\n- ")}`);
        }
        const declarations = declarationCheck.normalized;
        const allBaselineNames = baselineCommandNames(state.config.commands);
        const commandNames = [];
        const deferredPlan = [];
        const baselineWarnings = [
            ...configWarnings
        ];
        for (const name of allBaselineNames){
            const declaration = declarations.find((entry)=>entry.command === name);
            if (!declaration) {
                commandNames.push(name);
                continue;
            }
            const present = declaration.targets.filter((target)=>deferredTargetExists(state.codeDir, target));
            if (present.length === 0) {
                deferredPlan.push({
                    declaration,
                    missing: [
                        ...declaration.targets
                    ]
                });
                continue;
            }
            commandNames.push(name);
            baselineWarnings.push(`基线后置声明 ${name} 的目标在基线前已存在（${present.join("、")}）：本次按正常基线执行，不自动延后（失败请按 expected 分诊或修正声明）。`);
        }
        for (const declaration of declarations){
            if (allBaselineNames.includes(declaration.command)) continue;
            const missing = declaration.targets.filter((target)=>!deferredTargetExists(state.codeDir, target));
            if (missing.length === declaration.targets.length) {
                deferredPlan.push({
                    declaration,
                    missing
                });
            } else {
                baselineWarnings.push(`基线后置声明 ${declaration.command} 的目标在基线前已存在：该命令不在默认基线槽位，最终仍须目标存在且证据通过。`);
            }
        }
        const reuseBaseline = Boolean(state.baselineTriage?.completed && (state.implementationInputs ?? []).some((input)=>Boolean(input.closedAt)));
        if (reuseBaseline) {
            commandNames.length = 0;
            deferredPlan.length = 0;
        }
        const configSnapshot = Object.fromEntries(commandNames.map((name)=>[
                name,
                state.config.commands[name] ?? ""
            ]));
        const fingerprint = verificationSnapshot({
            ...state,
            baseCommit
        }, baseCommit);
        const expectedFailures = new Set((input.baselineExpectedFailures ?? []).map((name)=>String(name ?? "").trim()).filter(Boolean));
        const reason = input.baselineReason?.trim();
        return {
            kind: "run",
            codeDir: state.codeDir,
            branch: state.branch,
            baseCommit,
            commandNames,
            configSnapshot,
            allCommands: {
                ...state.config.commands
            },
            previousProbes: state.commandProbes,
            fingerprint,
            expectedFailures: [
                ...expectedFailures
            ],
            reason,
            configWarnings: baselineWarnings,
            deferredPlan,
            declarations,
            reuseBaseline
        };
    });
    if (pre.kind === "already") return pre.text;
    const recordProbes = (state, probes)=>{
        state.commandProbes = {
            ...state.commandProbes ?? {}
        };
        for (const result of probes){
            if (result.slot) state.commandProbes[result.slot] = result;
            appendEventForProbe(controlDir, id, context.agent, state, result);
        }
    };
    const probes = await probeConfiguredCommands(pre.allCommands, {
        cwd: pre.codeDir,
        previous: pre.previousProbes,
        force: true
    });
    const failedProbes = probes.filter((result)=>result.probe === "failed");
    if (failedProbes.length > 0) {
        const message = await withState(controlDir, id, {
            actor: context.agent,
            action: "development.start"
        }, (state)=>{
            if (context.agent === ROLE.lead) assertLeadSession(state, context);
            recordProbes(state, probes);
            state.baselineTriage = {
                completed: false,
                configOk: false,
                failures: [],
                reason: "命令探针失败（配置不可执行），未运行基线",
                triagedAt: nowIso()
            };
            return [
                "命令探针失败：配置的验证命令无法安全探测为可执行，未运行基线。",
                ...failedProbes.map((result)=>`- [${result.slot ?? "?"}] ${result.command}：${result.error ?? result.probe}`),
                '请修复命令配置（req_config）或安装工具后重新执行 req_dev_start；可用 req_protocol("verify.commands") 查看文法和示例。'
            ].join("\n");
        });
        throw new Error(message);
    }
    const plans = pre.commandNames.map((name)=>({
            name,
            kind: name,
            command: pre.configSnapshot[name],
            targeted: false
        }));
    const executed = await executeCommandPlans(controlDir, id, pre.codeDir, plans, true, {
        codeDir: pre.codeDir,
        baseCommit: pre.baseCommit
    });
    try {
        return await withState(controlDir, id, {
            actor: context.agent,
            action: "development.start",
            detail: (state)=>({
                    commands: pre.commandNames,
                    baselineCompleted: state.baselineTriage?.completed ?? false
                })
        }, (state)=>{
            if (context.agent === ROLE.lead) assertLeadSession(state, context);
            assertStage(state, [
                "development"
            ]);
            if (state.developmentStartedAt) {
                discardCandidates(executed);
                return `开发已经开始：${state.developmentStartedAt}\n- 分支：${state.branch}\n- base：${state.baseCommit}\n如需重新记录基线，请先确认当前状态。`;
            }
            for (const name of pre.commandNames){
                if ((state.config.commands[name] ?? "") !== pre.configSnapshot[name]) {
                    discardCandidates(executed);
                    throw commandChangedError("验证配置");
                }
            }
            recordProbes(state, probes);
            state.baseCommit = state.baseCommit ?? pre.baseCommit;
            const currentSnapshot = verificationSnapshot(state, state.baseCommit);
            if (currentSnapshot !== pre.fingerprint) {
                discardCandidates(executed);
                throw commandChangedError("代码/状态");
            }
            const currentFingerprint = state.baseCommit ? codeFingerprint(state.codeDir, state.baseCommit) : codeFingerprint(state.codeDir);
            const implementationInput = recordImplementationInput(state, {
                baseCommit: state.baseCommit ?? pre.baseCommit,
                branch: state.branch,
                startedBy: context.agent
            });
            const baseline = finalizeEvidence(state, executed, currentFingerprint, true, changeFingerprintsOf(state), {
                runBy: evidenceActorFor(context.agent, context.agent, context.sessionID)
            });
            const now = nowIso();
            const deferredRecords = pre.deferredPlan.map((entry)=>makeDeferredRecord(entry.declaration, now));
            state.config.baselineDeferred = pre.declarations;
            let failures;
            let completed;
            if (pre.reuseBaseline && state.baselineTriage?.completed) {
                failures = state.baselineTriage.failures ?? [];
                completed = true;
                state.baselineTriage.reusedFromRound = implementationInput.id;
                state.baselineTriage.triagedAt = state.baselineTriage.triagedAt ?? now;
                if (!state.baselineTriage.configOk) state.baselineTriage.configOk = true;
            } else {
                failures = baseline.filter((item)=>item.exitCode !== 0).map((item)=>{
                    const expected = pre.expectedFailures.includes(item.name);
                    const evidenceRecord = state.evidence.find((entry)=>entry.id === item.id);
                    const parsed = evidenceRecord?.parsedSummary;
                    const cases = baselineCasesFromParsed(parsed);
                    return {
                        name: item.name,
                        exitCode: item.exitCode,
                        expected,
                        ...expected ? {
                            reason: pre.reason || "主控标注为预期失败/配置错误"
                        } : {},
                        ...parsed ? {
                            cases,
                            structured: parsed.reliable !== false
                        } : {}
                    };
                });
                completed = failures.every((item)=>item.expected);
                state.baselineTriage = {
                    completed,
                    configOk: true,
                    failures,
                    ...pre.reason ? {
                        reason: pre.reason
                    } : {},
                    triagedAt: now,
                    ...deferredRecords.length > 0 ? {
                        deferred: deferredRecords
                    } : {}
                };
            }
            for (const entry of pre.deferredPlan){
                appendEvent(controlDir, id, {
                    at: now,
                    actor: context.agent,
                    action: "baseline.deferred.declared",
                    stage: state.stage,
                    revision: state.revision,
                    detail: {
                        command: entry.declaration.command,
                        targets: entry.declaration.targets,
                        reason: entry.declaration.reason,
                        missingAtBaseline: entry.missing
                    }
                });
            }
            if (deferredRecords.length > 0) {
                for (const event of syncDeferredBaseline(state, now)){
                    appendEvent(controlDir, id, {
                        at: now,
                        actor: context.agent,
                        action: event.action,
                        stage: state.stage,
                        revision: state.revision,
                        detail: event.detail
                    });
                }
            }
            if (!completed) {
                return [
                    "基线分诊未完成：存在未标注的基线失败。",
                    `- 失败命令：${failures.filter((item)=>!item.expected).map((item)=>`${item.name}(exit=${item.exitCode})`).join("、")}`,
                    '请通过 req_dev_start(baselineExpectedFailures=[...], baselineReason="...") 标注预期失败或配置错误后重新执行；开发门禁在基线分诊完成前会阻断。',
                    '若该失败是因为本需求才创建的测试/脚本/产物在基线尚不存在，请在 req_dev_start(deferredBaselineCommands=[{command:"unit", targets:["test/..."], reason:"..."}]) 中声明后重试（系统将自动延后该命令，且最终验证必须通过）；不要用 baselineExpectedFailures 标注这类情况。',
                    ...deferredRecords.map((record)=>`- 已延后（仅基线）${record.command}：目标 ${record.targets.join("、")}（最终验证必须通过）`),
                    ...baseline.map((item)=>`- 基线 ${item.id} ${item.name} exit=${item.exitCode}`)
                ].join("\n");
            }
            state.developmentStartedAt = now;
            return [
                `已开始开发。`,
                `- 分支：${state.branch}`,
                `- base commit：${state.baseCommit}`,
                `- 基线命令：${pre.commandNames.length ? pre.commandNames.join("、") : "无（开发门禁会因缺少命令失败）"}`,
                ...pre.configWarnings.length ? [
                    "",
                    "配置警告：",
                    ...pre.configWarnings.map((line)=>`- ${line}`)
                ] : [],
                ...baseline.map((item)=>`- 基线 ${item.id} ${item.name} exit=${item.exitCode}${failures.some((failure)=>failure.name === item.name && failure.expected) ? "（预期失败/配置错误已标注）" : ""}`),
                ...deferredRecords.length > 0 ? [
                    "",
                    "基线后置（仅基线跳过；最终验证必须通过，目标必须创建且当前指纹下证据 exit=0，不可豁免）：",
                    ...deferredRecords.map((record)=>`- ${record.command}：目标 ${record.targets.join("、")}（status=${record.status}；原因：${record.reason}）`)
                ] : [],
                "",
                "下一步：实现代码，编写单测与功能测试，然后调用 req_verify。"
            ].join("\n");
        });
    } catch (error) {
        discardCandidates(executed);
        throw error;
    }
}
const VERIFY_STAGES = [
    "development",
    "testing",
    "code_review",
    "test_code_review"
];
function verifyRoleBlocker(state, actor) {
    if (state.stage !== "code_review" && state.stage !== "test_code_review") return undefined;
    const author = STAGE_META[state.stage].author;
    if (!author || actor === author) return undefined;
    return `阶段 ${state.stage} 的 req_verify 只允许本阶段作者 ${author} 执行；当前是 ${actor}。`;
}
function assertVerifyAccess(state, context) {
    assertRole(context, [
        ROLE.developer,
        ROLE.tester
    ]);
    assertStage(state, VERIFY_STAGES);
    const blocker = verifyRoleBlocker(state, context.agent);
    if (blocker) throw new Error(blocker);
}
function gitContextOf(state) {
    try {
        if (!isGitRepo(state.codeDir)) return {};
        const gitHead = codeHead(state.codeDir);
        const gitBranch = currentBranch(state.codeDir);
        const dirty = !isWorkingTreeClean(state.codeDir);
        return {
            gitHead,
            gitBranch,
            dirty
        };
    } catch  {
        return {};
    }
}
function fingerprintOf(state) {
    return state.baseCommit ? codeFingerprint(state.codeDir, state.baseCommit) : codeFingerprint(state.codeDir);
}
const RERUN_CATEGORIES = [
    "environment",
    "config",
    "service-not-started",
    "test-instability"
];
export function planRerunFor(state, plan, fingerprint) {
    const keyTargets = [
        ...new Set(plan.targets ?? [])
    ].map((item)=>normalizeTarget(item)).sort().join("|");
    const sameTargets = (ev)=>[
            ...new Set(ev.targets ?? [])
        ].map((item)=>normalizeTarget(item)).sort().join("|") === keyTargets;
    const prior = (state.evidence ?? []).filter((ev)=>!ev.baseline && ev.kind === plan.kind && (ev.scope ?? undefined) === (plan.scope ?? undefined) && (plan.kind === "targeted" ? sameTargets(ev) : true) && ev.fingerprint === fingerprint);
    const priorFailureIds = prior.filter((ev)=>ev.exitCode !== 0).map((ev)=>ev.id);
    return {
        attempt: prior.length + 1,
        flaky: false,
        requiresReason: priorFailureIds.length > 0,
        priorEvidenceIds: prior.map((ev)=>ev.id),
        priorFailureIds
    };
}
export async function verify(controlDir, context, input) {
    assertRole(context, [
        ROLE.developer,
        ROLE.tester
    ]);
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    const names = input.names ?? [];
    const phase = input.phase;
    const pre = await withStateLock(controlDir, id, ()=>{
        const state = loadState(controlDir, id);
        assertVerifyAccess(state, context);
        const branchBlocker = verifyBranchBlocker(state);
        if (branchBlocker) throw new Error(branchBlocker);
        if (input.scope !== undefined && input.scope !== "targeted" && input.scope !== "global") {
            throw new Error(`非法 scope：${input.scope}（只允许 targeted 或 global）。`);
        }
        const targetedRequested = input.scope === "targeted" || names.includes("targeted");
        if (!targetedRequested && names.length === 0) {
            throw new Error("至少提供一个要执行的命令名。");
        }
        if (targetedRequested && names.some((name)=>name !== "targeted")) {
            throw new Error(`scope="targeted" 与 names 不兼容：names 不能同时包含 ${names.filter((name)=>name !== "targeted").join("、")}；局部回归只运行 targeted 槽位（names 省略或 ["targeted"]），全局验证请用 names=["functional"] 或 names=["test"]。`);
        }
        if (input.scope === "global" && names.some((name)=>name !== "functional" && name !== "test")) {
            throw new Error(`scope="global" 与 names 不兼容：全局证据只接受 functional/test 命令；${names.filter((name)=>name !== "functional" && name !== "test").map((name)=>`"${name}"`).join("、")} 不能标为全局证据（如需执行请不传 scope 或使用对应 names）。`);
        }
        if (input.defectId && !state.defects.some((defect)=>defect.id === input.defectId)) {
            throw new Error(`缺陷不存在：${input.defectId}`);
        }
        if (phase !== undefined && ![
            "pre-fix",
            "baseline",
            "after"
        ].includes(phase)) {
            throw new Error(`非法 phase：${String(phase)}（只允许 pre-fix / baseline / after）。`);
        }
        if (phase === "pre-fix" && !targetedRequested) {
            throw new Error("[ERR-EVID-034] phase=pre-fix 必须配合 scope=\"targeted\" 运行复现用例（并传 defectId）。");
        }
        if (phase === "pre-fix" && !input.defectId) {
            throw new Error("[ERR-EVID-034] phase=pre-fix 需要缺陷 ID（defectId→缺陷）以关联 red-green 红灯证据。");
        }
        if ((phase === "baseline" || phase === "after") && !input.defectId) {
            throw new Error("[ERR-NFR-052] phase=baseline/after 需要 defectId（缺陷同环境 NFR 对比证据必须绑定缺陷）。");
        }
        if (input.rerunReason !== undefined && input.rerunReason.trim().length < 4) {
            throw new Error("[ERR-EVID-003] rerunReason 至少 4 个字符（说明为何重跑）。");
        }
        if (input.rerunCategory !== undefined && !RERUN_CATEGORIES.includes(input.rerunCategory)) {
            throw new Error(`[ERR-EVID-003] 非法 rerunCategory：${input.rerunCategory}（只允许 environment/config/service-not-started/test-instability）。`);
        }
        if (input.flakyCause !== undefined && ![
            "environment",
            "product",
            "test-script"
        ].includes(input.flakyCause)) {
            throw new Error(`[ERR-TEST-042] 非法 flakyCause：${input.flakyCause}（只允许 environment/product/test-script）。`);
        }
        const snapshotFp = verificationSnapshot(state);
        const currentCodeFp = fingerprintOf(state);
        let plans;
        let commandNames;
        let willRunGlobal = false;
        let targets = [];
        if (targetedRequested) {
            if (!state.config.commands.targeted) {
                throw new Error(`未配置 targeted 命令。请由主控调用 req_config(commands={targeted:"..."})（命令可含 {targets} 占位，例如 node --test {targets}）。`);
            }
            const defect = input.defectId ? state.defects.find((entry)=>entry.id === input.defectId) : undefined;
            const explicit = (input.targets ?? []).map((target)=>target?.trim()).filter(Boolean);
            const inferred = defect?.affectedTests?.length ? defect.affectedTests : [];
            targets = explicit.length > 0 ? explicit : inferred;
            if (targets.length === 0) {
                throw new Error("scope=targeted 需要非空的 targets（受影响测试路径/名称），或传 defectId 且该缺陷已登记 affectedTests。");
            }
            if (phase === "pre-fix") {
                const hasTcTarget = targets.some((target)=>/^TC-\d{3}$/i.test(target.trim()));
                if (!defect?.linkedCase && !hasTcTarget) {
                    throw new Error("[ERR-EVID-034] pre-fix 复现证据必须明确复现 TC：请在缺陷登记 linkedCase（TC-ID）或在 targets 中传入 TC-ID。");
                }
            }
            const command = applyTargets(state.config.commands.targeted, targets, state.codeDir);
            assertSafeSynthesizedCommand(command, state.codeDir);
            plans = [
                {
                    name: "targeted",
                    kind: "targeted",
                    command,
                    targeted: true,
                    scope: "targeted",
                    targets,
                    defectId: input.defectId
                }
            ];
            commandNames = [
                "targeted"
            ];
        } else {
            willRunGlobal = input.scope === "global" || names.some((name)=>name === "functional" || name === "test");
            if (willRunGlobal) {
                const preflight = globalVerifyPreflightBlocker(state, currentCodeFp, effectivePolicy(state, context.config).defectPolicy);
                if (preflight) throw new Error(preflight);
            }
            plans = names.map((name)=>{
                const configured = state.config.commands[name];
                if (!configured) {
                    throw new Error([
                        `未配置 ${name} 命令。已配置：${Object.keys(state.config.commands).join("、") || "(无)"}。请由主控调用 req_config。`,
                        `- 原命令：(缺失)`,
                        `- 期望：req_config(commands={${JSON.stringify(name)}:"<单条可解析命令>"})`,
                        `- 示例：req_config(commands={${JSON.stringify(name)}:"node --test \\"test/*.test.mjs\\""})`,
                        `- 协议：verify.commands@1.0（示例见 req_protocol("verify.commands")）`
                    ].join("\n"));
                }
                if ([
                    "build",
                    "unit",
                    "functional",
                    "lint",
                    "nfr",
                    "smoke",
                    "targeted"
                ].includes(name)) {
                    for (const issue of validateVerificationCommandIssues(name, configured, state.codeDir)){
                        if (issue.severity !== "error") continue;
                        throw new Error(`验证命令不可执行（运行阶段复检）：\n- ${issue.message}`);
                    }
                }
                return {
                    name,
                    kind: name,
                    command: configured,
                    targeted: false,
                    scope: input.scope ?? (name === "functional" || name === "test" ? "global" : undefined),
                    ...input.defectId ? {
                        defectId: input.defectId
                    } : {}
                };
            });
            commandNames = names;
        }
        const rerunReason = input.rerunReason?.trim();
        const rerunCategory = input.rerunCategory;
        if (rerunReason && !rerunCategory || rerunCategory && !rerunReason) {
            throw new Error("[ERR-EVID-003] 重跑必须同时提供 rerunReason 与 rerunCategory。");
        }
        const acceptedItemsAll = [];
        for (const escalation of state.escalations ?? []){
            if (escalation.status !== "resolved") continue;
            acceptedItemsAll.push(...escalation.acceptedItems ?? [], ...escalation.acceptedItemKeys ?? []);
        }
        for (const plan of plans){
            const decision = planRerunFor(state, plan, currentCodeFp);
            if (decision.requiresReason && (!rerunReason || !rerunCategory)) {
                throw new Error(`[ERR-EVID-003] 同一指纹下该槽位此前已有失败证据（${decision.priorFailureIds.join("、")}）：重跑必须提供 rerunReason（≥4 字符）与 rerunCategory（environment/config/service-not-started/test-instability）；请先声明原因再重跑。`);
            }
            if (decision.attempt > 3) {
                const key = `rerun:${plan.kind}:${currentCodeFp}`;
                if (!acceptedItemsAll.some((item)=>String(item).trim().toLowerCase() === key.toLowerCase())) {
                    throw new Error(`[ERR-TEST-042] 槽位 ${plan.kind} 同一指纹已重跑 ${decision.attempt - 1} 次（>3）仍未通过：需真人 acceptedItems 精确包含 ${key} 才能继续重试（禁止无限重试）。`);
                }
            }
            plan.attempt = decision.attempt;
            if (rerunReason) plan.rerunReason = rerunReason;
            if (rerunCategory) plan.rerunCategory = rerunCategory;
            plan.flaky = rerunCategory === "test-instability";
            if (input.flakyCause) plan.flakyCause = input.flakyCause;
            if (phase) plan.phase = phase;
        }
        const configSnapshot = Object.fromEntries(commandNames.map((name)=>[
                name,
                state.config.commands[name] ?? ""
            ]));
        return {
            codeDir: state.codeDir,
            baseCommit: state.baseCommit,
            changeClasses: state.changeClasses,
            changeFingerprintMode: state.changeFingerprintMode,
            plans,
            commandNames,
            configSnapshot,
            targetedRequested,
            willRunGlobal,
            targets,
            snapshotFp,
            currentCodeFp,
            scope: input.scope,
            defectId: input.defectId
        };
    });
    const executed = await executeCommandPlans(controlDir, id, pre.codeDir, pre.plans, false, {
        codeDir: pre.codeDir,
        baseCommit: pre.baseCommit,
        changeClasses: pre.changeClasses,
        changeFingerprintMode: pre.changeFingerprintMode
    });
    try {
        return await withState(controlDir, id, {
            actor: context.agent,
            action: "verify.run",
            detail: {
                names,
                scope: input.scope ?? null,
                targets: input.targets ?? null,
                defectId: input.defectId ?? null,
                phase: input.phase ?? null,
                plans: pre.plans.map((plan)=>({
                        kind: plan.kind,
                        attempt: plan.attempt ?? null,
                        flaky: plan.flaky ?? false,
                        rerunReason: plan.rerunReason ?? null,
                        rerunCategory: plan.rerunCategory ?? null
                    }))
            }
        }, (current)=>{
            assertVerifyAccess(current, context);
            const branchBlocker = verifyBranchBlocker(current);
            if (branchBlocker) {
                discardCandidates(executed);
                throw new Error(branchBlocker);
            }
            for (const name of pre.commandNames){
                if ((current.config.commands[name] ?? "") !== pre.configSnapshot[name]) {
                    discardCandidates(executed);
                    throw commandChangedError("验证配置");
                }
            }
            if (pre.defectId && !current.defects.some((defect)=>defect.id === pre.defectId)) {
                discardCandidates(executed);
                throw commandChangedError("缺陷状态");
            }
            const currentFp = fingerprintOf(current);
            const currentSnapshot = verificationSnapshot(current);
            if (currentSnapshot !== pre.snapshotFp) {
                discardCandidates(executed);
                throw commandChangedError("代码/状态");
            }
            if (pre.willRunGlobal) {
                const preflight = globalVerifyPreflightBlocker(current, currentFp, effectivePolicy(current, context.config).defectPolicy);
                if (preflight) {
                    discardCandidates(executed);
                    throw new Error(preflight);
                }
            }
            if (pre.plans.some((plan)=>plan.phase === "pre-fix") && executed.every((item)=>item.exitCode === 0)) {
                discardCandidates(executed);
                throw new Error("[ERR-EVID-034] pre-fix 复现命令 exit=0：测试未在未修复代码上失败，不能作为 red-green 红灯证据（禁止伪造 pre-fix 证据）。");
            }
            const results = finalizeEvidence(current, executed, currentFp, false, changeFingerprintsOf(current), {
                phase,
                runBy: evidenceActorFor(context.agent, context.agent, context.sessionID)
            });
            if (pre.targetedRequested && pre.defectId) {
                for (const result of results)recordDefectEvidence(current, pre.defectId, result.id);
            }
            if (pre.willRunGlobal) {
                const defectBatches = collectChangeBatches(current).filter((batch)=>batch.kind === "defect").sort((a, b)=>b.openedAt.localeCompare(a.openedAt));
                const openBatch = defectBatches.find((batch)=>!batch.closedAt) ?? defectBatches.find((batch)=>batch.globalFingerprint !== currentFp && batch.items.some((item)=>item.kind === "defect" && current.defects.find((defect)=>defect.id === item.ref)?.status !== "rejected"));
                if (openBatch) {
                    const coveredDefects = openBatch.items.filter((item)=>item.kind === "defect" && item.status !== "rejected").map((item)=>item.ref);
                    const globalResults = [];
                    for (const result of results){
                        const evidenceRecord = current.evidence.find((entry)=>entry.id === result.id);
                        if (!evidenceRecord || evidenceScope(evidenceRecord) !== "global") continue;
                        evidenceRecord.batchId = openBatch.id;
                        evidenceRecord.coveredDefects = [
                            ...coveredDefects
                        ];
                        globalResults.push({
                            id: result.id,
                            exitCode: result.exitCode
                        });
                    }
                    const passing = globalResults.find((entry)=>entry.exitCode === 0);
                    if (passing && globalResults.every((entry)=>entry.exitCode === 0)) {
                        const wasClosed = Boolean(openBatch.closedAt);
                        try {
                            recordBatchGlobalEvidence(current, openBatch.id, passing.id, currentFp);
                        } catch  {}
                        if (!wasClosed && openBatch.closedAt) {
                            emitBatchEvent(controlDir, id, current, "batch.closed", {
                                batchId: openBatch.id,
                                kind: openBatch.kind,
                                items: openBatch.items.map((entry)=>entry.ref)
                            });
                        }
                    }
                }
            }
            if (phase === "pre-fix" && pre.defectId) {
                const defect = current.defects.find((entry)=>entry.id === pre.defectId);
                const evidenceId = results.find((item)=>item.exitCode !== 0)?.id ?? results[0]?.id;
                const evidenceRecord = current.evidence.find((item)=>item.id === evidenceId);
                if (defect && evidenceRecord) {
                    const tcFromTargets = (evidenceRecord.targets ?? []).find((target)=>/^TC-\d{3}$/i.test(target.trim()));
                    const failedCases = (evidenceRecord.parsedSummary?.cases ?? []).filter((item)=>item.status === "failed");
                    const tcFromCases = failedCases.map((item)=>/\bTC-\d{3}\b/.exec(`${item.id} ${item.name} ${item.file ?? ""}`)?.[0]).find(Boolean);
                    const reproTcId = defect.linkedCase || tcFromCases || tcFromTargets?.trim().toUpperCase() || "";
                    const failedCase = failedCases.find((item)=>[
                            item.id,
                            item.name,
                            item.file
                        ].some((value)=>typeof value === "string" && tcIdMatches(value, reproTcId))) ?? failedCases[0];
                    defect.redGreen = {
                        preFixEvidenceId: evidenceRecord.id,
                        preFixFingerprint: evidenceRecord.fingerprint,
                        reproTcId,
                        ...failedCase?.file ? {
                            reproTestFiles: [
                                failedCase.file
                            ]
                        } : {},
                        failureSignature: failureSignature({
                            name: failedCase?.name ?? reproTcId,
                            failureMessage: failedCase?.failureMessage ?? evidenceRecord.summary
                        }),
                        recordedBy: context.agent,
                        recordedAt: nowIso()
                    };
                }
            }
            if ((phase === "baseline" || phase === "after") && pre.defectId) {
                const defect = current.defects.find((entry)=>entry.id === pre.defectId);
                const evidenceId = results[0]?.id;
                if (defect && evidenceId) {
                    defect.nfrScope = defect.nfrScope ?? {};
                    if (phase === "baseline") defect.nfrScope.nfrBaselineEvidenceId = evidenceId;
                    else defect.nfrScope.nfrAfterEvidenceId = evidenceId;
                }
            }
            const deferredEvents = syncDeferredBaseline(current, nowIso());
            for (const event of deferredEvents){
                appendEvent(controlDir, id, {
                    at: nowIso(),
                    actor: context.agent,
                    action: event.action,
                    stage: current.stage,
                    revision: current.revision,
                    detail: event.detail
                });
            }
            if (pre.plans.some((plan)=>plan.kind === "smoke")) {
                try {
                    const sync = syncEvidenceRefreshRequests(current);
                    for (const event of sync.events){
                        appendEvent(controlDir, id, {
                            at: nowIso(),
                            actor: context.agent,
                            action: event.action,
                            stage: current.stage,
                            revision: current.revision,
                            detail: event.detail
                        });
                    }
                } catch  {}
            }
            const failed = results.filter((item)=>item.exitCode !== 0);
            const structuredLines = results.flatMap((item)=>{
                const ev = current.evidence.find((entry)=>entry.id === item.id);
                const parsed = ev?.parsedSummary;
                if (!parsed) return [];
                return [
                    `- 结构化结果：${item.id} passed ${parsed.passed} / failed ${parsed.failed} / skipped ${parsed.skipped}（format=${parsed.format}${parsed.reliable ? "" : "，reliable=false"}）`
                ];
            });
            if (pre.targetedRequested) {
                return [
                    `已执行 ${results.length} 个局部回归命令（目标：${pre.targets.join("、")}）。`,
                    ...results.map((item)=>`- ${item.id} ${item.name}: exit=${item.exitCode} command=${item.command}`),
                    ...structuredLines,
                    failed.length ? `失败 ${failed.length} 个，请修复后重新执行局部回归。` : "局部回归命令全部通过。"
                ].join("\n");
            }
            return [
                `已执行 ${results.length} 个命令。`,
                ...results.map((item)=>`- ${item.id} ${item.name}: exit=${item.exitCode} command=${item.command}`),
                ...structuredLines,
                failed.length ? `失败 ${failed.length} 个，请修复后重新执行。` : "全部命令通过。"
            ].join("\n");
        });
    } catch (error) {
        discardCandidates(executed);
        throw error;
    }
}
function evidenceSlotFresh(item, slot, current, slotCtx) {
    if (!slotCtx) return item.fingerprint === current;
    if (slotCtx.mode === "slots" && item.fingerprints) {
        if (item.fingerprints.rulesDigest !== slotCtx.current.rulesDigest) return false;
        return slotDependencies(slot).every((cls)=>item.fingerprints[cls] === slotCtx.current[cls]);
    }
    if (slotCtx.mode === "slots") return item.fingerprint === slotCtx.codeFingerprint;
    return item.fingerprint === current;
}
export const GLOBAL_EVIDENCE_KINDS = [
    "functional",
    "test"
];
export function evidenceScope(evidence) {
    if (evidence.scope === "targeted" || evidence.kind === "targeted") return "targeted";
    if (evidence.kind !== undefined && GLOBAL_EVIDENCE_KINDS.includes(evidence.kind)) {
        return "global";
    }
    return "other";
}
function normalizeTarget(value) {
    return value.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
}
export function targetCovers(targets, required) {
    const want = normalizeTarget(required);
    if (!want) return true;
    const wantTc = /^TC-\d{3}$/i.test(required.trim()) ? required.trim().toUpperCase() : undefined;
    return targets.some((target)=>{
        const rawTarget = target.trim().replace(/\\/g, "/");
        const value = normalizeTarget(target);
        if (!value) return false;
        if (wantTc) return tcIdMatches(rawTarget.toUpperCase(), wantTc);
        if (value === want) return true;
        const isDirectory = rawTarget.endsWith("/");
        if (isDirectory && want.startsWith(`${value}/`)) return true;
        return false;
    });
}
function byTime(items) {
    return [
        ...items
    ].sort((a, b)=>a.at.localeCompare(b.at));
}
function localRequiredTests(defect) {
    const items = [
        defect.linkedCase,
        ...defect.affectedTests ?? []
    ].map((item)=>item?.trim()).filter((item)=>Boolean(item));
    return [
        ...new Set(items)
    ];
}
function localTargetedBlocker(defect, evidence, current, slotCtx) {
    const fixedAt = defect.fixedAt ?? "";
    const required = localRequiredTests(defect);
    if (!required.length) {
        return `缺陷 ${defect.id} 为局部修复但缺少受影响测试清单；请重新 req_defect(action="fix", impactScope="local", affectedTests=[...])。`;
    }
    const targeteds = byTime(evidence.filter((item)=>!item.baseline && evidenceScope(item) === "targeted" && evidenceSlotFresh(item, "targeted", current, slotCtx) && (!fixedAt || item.at >= fixedAt)));
    if (!targeteds.length) {
        return `缺陷 ${defect.id} 为局部修复：必须先运行局部回归并通过（req_verify(scope="targeted", targets=[${required.join(", ")}])），再执行全局验证。`;
    }
    const local = targeteds[targeteds.length - 1];
    if (local.exitCode !== 0) {
        return `局部回归证据 ${local.id} 退出码为 ${local.exitCode}，请修复后重新运行局部回归（req_verify(scope="targeted", targets=[...])）。`;
    }
    const missing = required.filter((item)=>!targetCovers(local.targets ?? [], item));
    if (missing.length > 0) {
        return `局部回归证据 ${local.id} 的目标未覆盖缺陷复现用例/受影响测试：${missing.join("、")}；请重新运行 req_verify(scope="targeted", targets=[...]) 覆盖全部目标。`;
    }
    return undefined;
}
export function defectRegressionLayeredBlocker(defect, evidence, current, baseCommit, slotCtx, policy = "strict") {
    if (!baseCommit) {
        return "缺少 base commit，无法验证回归。请先在开发入口记录基线（req_dev_start）。";
    }
    const fixedAt = defect.fixedAt ?? "";
    const inRound = (item)=>!item.baseline && evidenceSlotFresh(item, "functional", current, slotCtx) && (!fixedAt || item.at >= fixedAt);
    if (policy !== "strict" && defect.severity !== "blocker") {
        if ((defect.impactScope ?? "global") === "local") {
            return localTargetedBlocker(defect, evidence, current, slotCtx);
        }
        return undefined;
    }
    if ((defect.impactScope ?? "global") === "local") {
        const localBlocker = localTargetedBlocker(defect, evidence, current, slotCtx);
        if (localBlocker) return localBlocker;
        const legal = byTime(evidence.filter((item)=>inRound(item)));
        const local = byTime(legal.filter((item)=>evidenceScope(item) === "targeted")).at(-1);
        const globals = byTime(legal.filter((item)=>evidenceScope(item) === "global"));
        if (globals.length > 1) {
            return `缺陷 ${defect.id} 本轮全局验证已执行一次（${globals.map((item)=>item.id).join("、")}）；同一修复轮次只允许一次全局验证，拒绝再次验证。全局失败请修复后进入新轮次（req_defect(action="fix")），或等待测试复验。`;
        }
        if (globals.length === 0) {
            return `缺陷 ${defect.id} 局部验证已通过（${local.id}），但缺少之后的全局验证；请运行一次 req_verify(names=["functional"])（同一修复轮次全局验证只执行一次）。`;
        }
        const global = globals[0];
        if (global.at <= local.at) {
            return `全局回归证据 ${global.id} 早于局部回归通过（${local.id}）；必须先局部通过、后执行一次全局验证。请修复后进入新轮次重新执行。`;
        }
        if (global.exitCode !== 0) {
            return `全局回归证据 ${global.id} 退出码为 ${global.exitCode}；本轮全局验证已执行一次，请修复后进入新轮次（req_defect(action="fix")）并重新运行，或等待测试复验。`;
        }
        return undefined;
    }
    const globalsAll = byTime(evidence.filter((item)=>!item.baseline && evidenceScope(item) === "global"));
    if (globalsAll.length === 0) {
        return `缺陷 ${defect.id} 验证前必须先运行回归：req_verify(names=["functional"])。`;
    }
    const roundGlobals = globalsAll.filter((item)=>inRound(item));
    if (roundGlobals.length > 1) {
        return `缺陷 ${defect.id} 本轮全局验证已执行一次（${roundGlobals.map((item)=>item.id).join("、")}）；同一修复轮次只允许一次全局验证，拒绝再次验证。全局失败请修复后进入新轮次（req_defect(action="fix")），或等待测试复验。`;
    }
    const latest = globalsAll[globalsAll.length - 1];
    if (latest.exitCode !== 0) {
        return `回归证据 ${latest.id} 退出码为 ${latest.exitCode}，请修复后重新运行。`;
    }
    if (!evidenceSlotFresh(latest, "functional", current, slotCtx)) {
        return `回归证据 ${latest.id} 不是针对当前代码；请提交修复后重新运行 req_verify。`;
    }
    if (defect.fixedAt && latest.at < defect.fixedAt) {
        return `回归证据 ${latest.id} 早于缺陷修复时间；请修复后重新运行 req_verify。`;
    }
    return undefined;
}
export function defectRegressionBlocker(defect, latest, current, baseCommit, slotCtx) {
    return defectRegressionLayeredBlocker(defect, latest ? [
        latest
    ] : [], current, baseCommit, slotCtx);
}
export function globalVerifyPreflightBlocker(state, current, policy = "strict") {
    let slotCtx;
    try {
        slotCtx = changeFingerprintMode(state) === "slots" ? slotContextForState(state) : undefined;
    } catch  {
        slotCtx = undefined;
    }
    if (policy !== "strict") {
        if (policy === "balanced") {
            const batch = joinableDefectBatch(state, state.stage);
            if (batch) {
                for (const item of batch.items){
                    if (item.kind !== "defect") continue;
                    const defect = state.defects.find((entry)=>entry.id === item.ref);
                    if (!defect || defect.status !== "fixed") continue;
                    if ((defect.impactScope ?? "global") !== "local") continue;
                    const subject = {
                        id: defect.id,
                        fixedAt: defect.fixedAt,
                        impactScope: defect.impactScope,
                        linkedCase: defect.linkedCase,
                        affectedTests: defect.affectedTests,
                        severity: defect.severity
                    };
                    const localBlocker = localTargetedBlocker(subject, state.evidence, current, slotCtx);
                    if (localBlocker) {
                        return `批次 ${batch.id} 尚有局部缺陷未完成 targeted 验证（${defect.id}）：${localBlocker}；请先完成批次内全部局部 targeted 通过后，再执行一次批次全局验证。`;
                    }
                }
            }
        }
        for (const defect of state.defects){
            if (defect.severity !== "blocker" || defect.status !== "fixed" || !defect.fixedAt) continue;
            const globals = state.evidence.filter((item)=>!item.baseline && evidenceScope(item) === "global" && evidenceSlotFresh(item, "functional", current, slotCtx) && item.at >= defect.fixedAt);
            if (globals.length > 0) {
                return `blocker 缺陷 ${defect.id} 本轮全局验证已执行一次（${globals.map((item)=>item.id).join("、")}，修复时间 ${defect.fixedAt}）；拒绝重复执行全局验证。`;
            }
        }
        return undefined;
    }
    for (const defect of state.defects){
        if (defect.status !== "fixed" || !defect.fixedAt) continue;
        const subject = {
            id: defect.id,
            fixedAt: defect.fixedAt,
            impactScope: defect.impactScope,
            linkedCase: defect.linkedCase,
            affectedTests: defect.affectedTests
        };
        if ((defect.impactScope ?? "global") === "local") {
            const localBlocker = localTargetedBlocker(subject, state.evidence, current, slotCtx);
            if (localBlocker) {
                return `缺陷 ${defect.id} 为局部修复，尚不能执行全局验证：${localBlocker}`;
            }
        }
        const globals = state.evidence.filter((item)=>!item.baseline && evidenceScope(item) === "global" && evidenceSlotFresh(item, "functional", current, slotCtx) && item.at >= defect.fixedAt);
        if (globals.length > 0) {
            return `缺陷 ${defect.id} 本轮全局验证已执行一次（${globals.map((item)=>item.id).join("、")}，修复时间 ${defect.fixedAt}）；拒绝重复执行全局验证。若全局失败请修复后进入新轮次（req_defect(action="fix")），或等待测试复验。`;
        }
    }
    return undefined;
}
export function defectRequiresNfrEvidence(state, defect, policy = "strict") {
    if (defect.touchesExecutionPath === true) return true;
    const explicit = defect.nfrScope?.affectedNfrIds ?? defect.affectedNfrIds;
    if (policy === "strict") {
        if (Array.isArray(explicit)) return explicit.length > 0;
        return nfrEvidenceIndicatorsFor(state).length > 0;
    }
    if (Array.isArray(explicit) && explicit.length > 0) return true;
    if (defect.executionPathConfirmed === true) return true;
    if (defect.executionPathConfirmed === false) return false;
    const analysis = defect.impactAnalysis ?? "";
    if (executionPathHitText(analysis)) return true;
    const files = defect.changedFiles ?? [];
    if (files.some((file)=>/(执行路径|关键路径|热路径|性能|吞吐|延迟|内存|CPU|资源敏感)/.test(file))) return true;
    if ((defect.impactScope ?? "global") === "local" && analysis.trim().length > 0) return false;
    return true;
}
function acceptedRawItems(state) {
    const out = [];
    for (const escalation of state.escalations ?? []){
        if (escalation.status !== "resolved") continue;
        for (const item of [
            ...escalation.acceptedItems ?? [],
            ...escalation.acceptedItemKeys ?? []
        ]){
            const text = String(item ?? "").trim();
            if (text) out.push(text);
        }
    }
    return out;
}
function normalizeNfrScopeIds(state, ids) {
    const applicable = applicableNfrRequirements(state);
    const refs = new Map();
    for (const req of applicable.requirements){
        if (req.nfrId) refs.set(req.nfrId.toUpperCase(), req.nfrId);
        refs.set(req.indicator.trim().toLowerCase(), req.nfrId ?? req.indicator);
        refs.set(req.ref.toUpperCase(), req.nfrId ?? req.ref);
    }
    const normalized = [];
    const unknown = [];
    for (const raw of ids){
        const key = String(raw ?? "").trim();
        if (!key) continue;
        const found = refs.get(key.toUpperCase()) ?? refs.get(key.toLowerCase());
        if (!found) unknown.push(key);
        else if (!normalized.includes(found)) normalized.push(found);
    }
    return {
        ids: normalized,
        unknown
    };
}
function deriveExecutionPathNfrIds(state) {
    const applicable = applicableNfrRequirements(state);
    return applicable.requirements.filter((req)=>riskDomainForCategory(req.category).id === "perf-capacity-cost").map((req)=>req.nfrId || req.indicator);
}
export function defectNfrEvidenceBlocker(defect, evidence, current, required, slotCtx) {
    if (!required) return undefined;
    const fixedAt = defect.fixedAt ?? "";
    const valid = evidence.filter((item)=>!item.baseline && item.kind === "nfr" && item.exitCode === 0 && evidenceSlotFresh(item, "nfr", current, slotCtx) && (!fixedAt || item.at >= fixedAt));
    if (valid.length === 0) {
        return `缺陷 ${defect.id} 触及执行路径或需求存在 NFR 指标：缺陷验证前必须有当前代码指纹下通过、修复后的 nfr 证据；请运行 req_verify(names=["nfr"])（IMP-0038）。`;
    }
    return undefined;
}
function emitBatchEvent(controlDir, id, state, action, detail) {
    appendEvent(controlDir, id, {
        at: nowIso(),
        actor: "system",
        action,
        stage: state.stage,
        revision: state.revision,
        detail
    });
}
function defectBatchItem(defect, status, at) {
    return {
        ref: defect.id,
        kind: "defect",
        status,
        addedAt: at,
        ...defect.impactScope ? {
            suggestedScope: defect.impactScope
        } : {},
        ...defect.affectedTests ? {
            affectedTests: defect.affectedTests
        } : {}
    };
}
function joinDefectBatch(state, defect, context, controlDir, id) {
    const before = collectChangeBatches(state).find((batch)=>batch.kind === "defect" && !batch.closedAt && !batch.globalCompletedAt);
    const batch = openOrJoinBatch(state, "defect", state.stage, [
        defectBatchItem(defect, "fixed", nowIso())
    ], defect.impactScope ?? "global", context.agent);
    defect.batchId = batch.id;
    if (!before || before.id !== batch.id) {
        emitBatchEvent(controlDir, id, state, "batch.opened", {
            batchId: batch.id,
            kind: "defect",
            items: [
                defect.id
            ]
        });
    } else {
        emitBatchEvent(controlDir, id, state, "batch.item-added", {
            batchId: batch.id,
            kind: "defect",
            items: [
                defect.id
            ]
        });
    }
    return batch;
}
export async function defectAction(controlDir, context, input) {
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    if (input.action === "add") {
        assertRole(context, [
            ROLE.tester
        ]);
    } else if (input.action === "fix") {
        assertRole(context, [
            ROLE.developer
        ]);
    } else if (input.action === "dispute") {
        assertRole(context, [
            ROLE.developer,
            ROLE.lead
        ]);
    } else {
        assertRole(context, [
            ROLE.tester
        ]);
    }
    return withState(controlDir, id, {
        actor: context.agent,
        action: `defect.${input.action}`,
        detail: {
            defectId: input.defectId ?? null
        }
    }, (state)=>{
        assertStage(state, [
            "testing"
        ]);
        if (input.action === "add") {
            if (!input.title?.trim()) throw new Error("缺陷标题不能为空。");
            if (!input.severity) throw new Error("缺陷严重级别不能为空。");
            if (![
                "blocker",
                "major",
                "minor"
            ].includes(input.severity)) {
                throw new Error(`非法严重级别：${input.severity}`);
            }
            const defect = {
                id: nextDefectId(state),
                title: input.title.trim(),
                severity: input.severity,
                status: "open",
                steps: input.steps?.trim() ?? "",
                expected: input.expected?.trim() ?? "",
                actual: input.actual?.trim() ?? "",
                linkedCase: input.linkedCase?.trim(),
                raisedBy: context.agent,
                raisedAt: nowIso()
            };
            saveDefectSnapshot(controlDir, id, defect.id, captureCodeSnapshot(state.codeDir));
            defect.snapshotId = defect.id;
            state.defects.push(defect);
            return `已新增缺陷 ${defect.id}（${defect.severity}）：${defect.title}`;
        }
        const defect = state.defects.find((entry)=>entry.id === input.defectId);
        if (!defect) throw new Error(`缺陷不存在：${input.defectId}`);
        if (input.action === "dispute") {
            if (defect.status === "verified" || defect.status === "rejected") {
                throw new Error(`缺陷 ${defect.id} 当前状态是 ${defect.status}，不能提出争议。`);
            }
            if (!input.note?.trim()) throw new Error("[ERR-DEF-021] 缺陷争议必须填写理由（note）。");
            defect.disputed = {
                by: context.agent,
                at: nowIso(),
                note: input.note.trim()
            };
            return `缺陷 ${defect.id} 已标记争议（${context.agent}）；tester 验证/拒绝前需要第二判断（resolved ESC 接受项精确含 defect:${defect.id}）。`;
        }
        if (input.action === "verify" || input.action === "reject") {
            if (defect.disputed) {
                if (!defect.disputed.by || !defect.disputed.at || !String(defect.disputed.note ?? "").trim()) {
                    throw new Error(`[ERR-DEF-021] 缺陷 ${defect.id} 的争议记录非法（缺少提出人/时间/理由）。`);
                }
            }
            const needsSecondJudgment = defect.severity === "blocker" || Boolean(defect.disputed);
            if (needsSecondJudgment) {
                if (defect.secondJudgment && (!defect.secondJudgment.at || !defect.secondJudgment.kind)) {
                    throw new Error(`[ERR-DEF-021] 缺陷 ${defect.id} 的第二判断记录非法。`);
                }
                const keys = [
                    `defect:${defect.id}`,
                    `defect:${defect.id}:${input.action}`
                ];
                const accepted = state.escalations.find((escalation)=>escalation.status === "resolved" && escalationAcceptsAnyKey(escalation, keys));
                if (!accepted) {
                    throw new Error(`[ERR-DEF-020] 缺陷 ${defect.id} 为 blocker 或存在争议：tester ${input.action} 前必须有第二判断（提出人验收或质量评审）。请由主控以 req_escalate(action="resolve", acceptedItems=["defect:${defect.id}"]) 记录精确接受项后重试。`);
                }
                defect.secondJudgment = {
                    kind: "human-acceptance",
                    escalationId: accepted.id,
                    by: context.agent,
                    at: nowIso(),
                    note: accepted.decision ?? `accepted defect:${defect.id}`
                };
            }
        }
        if (input.action === "fix") {
            if (defect.status !== "open" && defect.status !== "fixed") {
                throw new Error(`缺陷 ${defect.id} 当前状态是 ${defect.status}，不能标记修复。`);
            }
            if (input.impactScope !== undefined && input.impactScope !== "local" && input.impactScope !== "global") {
                throw new Error(`非法 impactScope：${input.impactScope}（只允许 local 或 global）。`);
            }
            if (input.affectedTests !== undefined && !Array.isArray(input.affectedTests)) {
                throw new Error("affectedTests 必须是字符串数组。");
            }
            let affectedTests = [
                ...new Set((input.affectedTests ?? []).map((item)=>typeof item === "string" ? item.trim() : "").filter(Boolean))
            ];
            if (input.touchesExecutionPath !== undefined && typeof input.touchesExecutionPath !== "boolean") {
                throw new Error("touchesExecutionPath 必须是布尔值。");
            }
            const beforeSnapshot = loadDefectSnapshot(controlDir, id, defect.id);
            const afterSnapshot = captureCodeSnapshot(state.codeDir);
            const derivation = deriveDefectImpact({
                state,
                defect: {
                    id: defect.id,
                    severity: defect.severity,
                    linkedCase: defect.linkedCase,
                    affectedTests: defect.affectedTests
                },
                before: beforeSnapshot,
                after: afterSnapshot,
                derivedBy: context.agent
            });
            defect.impactSuggestion = {
                suggestedScope: derivation.suggestedScope,
                affectedTests: derivation.affectedTests,
                reasons: derivation.reasons,
                uncertain: derivation.uncertain,
                changedFiles: derivation.changedFiles,
                derivedBy: derivation.derivedBy,
                derivedAt: derivation.derivedAt
            };
            defect.changedFiles = derivation.changedFiles;
            let impactScope;
            if (input.impactScope === undefined) {
                if (input.confirmImpact === true && derivation.suggestedScope === "local") {
                    impactScope = "local";
                    if (affectedTests.length === 0) affectedTests = [
                        ...derivation.affectedTests
                    ];
                    defect.impactConfirmedBy = context.agent;
                    defect.impactConfirmedAt = nowIso();
                } else {
                    impactScope = "global";
                    if (input.confirmImpact === true) {
                        defect.impactConfirmedBy = context.agent;
                        defect.impactConfirmedAt = nowIso();
                    }
                }
            } else {
                impactScope = input.impactScope;
                if (impactScope === "local") {
                    if (input.confirmImpact === true && affectedTests.length === 0) {
                        affectedTests = [
                            ...derivation.affectedTests
                        ];
                    }
                    if (affectedTests.length === 0) {
                        throw new Error("局部修复（impactScope=local）必须提供非空 affectedTests（受影响测试路径/名称清单），或用 confirmImpact=true 确认自动推导的受影响测试建议。");
                    }
                    defect.impactConfirmedBy = context.agent;
                    defect.impactConfirmedAt = nowIso();
                }
            }
            if (impactScope === "local" && affectedTests.length === 0) {
                throw new Error("局部修复（impactScope=local）必须提供非空 affectedTests（受影响测试路径/名称清单）。");
            }
            defect.impactScope = impactScope;
            if (affectedTests.length > 0) defect.affectedTests = affectedTests;
            if (input.impactAnalysis !== undefined) defect.impactAnalysis = input.impactAnalysis.trim();
            if (input.touchesExecutionPath !== undefined) {
                defect.touchesExecutionPath = input.touchesExecutionPath;
            } else if (input.impactAnalysis && executionPathHitText(input.impactAnalysis)) {
                defect.touchesExecutionPath = true;
            }
            if (input.affectedNfrIds !== undefined) {
                if (!Array.isArray(input.affectedNfrIds)) {
                    throw new Error("affectedNfrIds 必须是 NFR-ID 字符串数组。");
                }
                const normalized = normalizeNfrScopeIds(state, input.affectedNfrIds);
                if (normalized.unknown.length > 0) {
                    throw new Error(`[ERR-NFR-051] 缺陷 ${defect.id} 的 affectedNfrIds 含未知/不适用 NFR：${normalized.unknown.join("、")}。`);
                }
                defect.affectedNfrIds = normalized.ids;
                defect.nfrScope = {
                    ...defect.nfrScope ?? {},
                    affectedNfrIds: normalized.ids,
                    ...input.affectedNfrBasis ? {
                        affectedNfrBasis: input.affectedNfrBasis.trim()
                    } : {},
                    nfrImpactProposedBy: context.agent,
                    nfrImpactProposedAt: nowIso()
                };
            } else if (defect.touchesExecutionPath === true) {
                const derived = deriveExecutionPathNfrIds(state);
                defect.nfrScope = {
                    ...defect.nfrScope ?? {},
                    affectedNfrIds: derived,
                    affectedNfrBasis: input.affectedNfrBasis?.trim() || "由 touchesExecutionPath 映射到性能/容量/成本域 NFR",
                    nfrImpactProposedBy: context.agent,
                    nfrImpactProposedAt: nowIso(),
                    executionPathDerived: true
                };
                defect.affectedNfrIds = derived;
            }
            if (input.regressionBudget !== undefined) {
                const budget = input.regressionBudget;
                if (!budget || typeof budget !== "object" || ![
                    "abs",
                    "ratio"
                ].includes(budget.operator) || typeof budget.value !== "number" || !Number.isFinite(budget.value) || budget.value <= 0 || typeof budget.basis !== "string" || budget.basis.trim().length < 4) {
                    throw new Error(`[ERR-NFR-053] 缺陷 ${defect.id} 的 regressionBudget 非法（需 {nfrId, operator: abs|ratio, value>0, basis}）。`);
                }
                const normalized = normalizeNfrScopeIds(state, [
                    budget.nfrId
                ]);
                if (normalized.unknown.length > 0) {
                    throw new Error(`[ERR-NFR-053] 缺陷 ${defect.id} 的 regressionBudget.nfrId 未知/不适用：${budget.nfrId}。`);
                }
                const scopeIds = defect.nfrScope?.affectedNfrIds ?? [];
                if (scopeIds.length > 0 && !scopeIds.includes(normalized.ids[0])) {
                    throw new Error(`[ERR-NFR-053] 缺陷 ${defect.id} 的 regressionBudget.nfrId=${normalized.ids[0]} 不在 affectedNfrIds 内。`);
                }
                defect.nfrScope = {
                    ...defect.nfrScope ?? {},
                    regressionBudget: {
                        nfrId: normalized.ids[0],
                        operator: budget.operator,
                        value: budget.value,
                        basis: budget.basis.trim()
                    }
                };
            }
            if (isWorkflowV2(state) && hasDesignArtifacts(state) && (defect.severity === "blocker" || defect.severity === "major")) {
                const redGreen = defect.redGreen;
                let validChain = false;
                if (redGreen) {
                    const pre = state.evidence.find((entry)=>entry.id === redGreen.preFixEvidenceId);
                    const linked = pre && (pre.defectId === defect.id || (pre.defectIds ?? []).includes(defect.id));
                    const sameTc = !defect.linkedCase || redGreen.reproTcId === defect.linkedCase;
                    validChain = Boolean(pre && linked && pre.phase === "pre-fix" && pre.exitCode !== 0 && pre.fingerprint === redGreen.preFixFingerprint && redGreen.reproTcId && sameTc);
                    if (pre && !validChain) {
                        throw new Error(`[ERR-EVID-034] 缺陷 ${defect.id} 的 red-green 红灯证据无效（需 phase=pre-fix、exit≠0、指纹=preFixFingerprint、绑定该缺陷且复现 TC 与 linkedCase 一致）。`);
                    }
                }
                if (!validChain) {
                    let exception = defect.redGreenException;
                    if (input.redGreenException) {
                        const candidate = input.redGreenException;
                        const reason = String(candidate.reason ?? "").trim();
                        const steps = String(candidate.minimalSteps ?? "").trim();
                        const confirmedBy = String(candidate.confirmedBy ?? "req-tester").trim();
                        if (reason.length < 8 || steps.length < 8) {
                            throw new Error(`[ERR-EVID-034] 缺陷 ${defect.id} 的 redGreenException 需要具体 reason（≥8 字符）与 minimalSteps（≥8 字符）。`);
                        }
                        if (confirmedBy !== "req-tester") {
                            throw new Error(`[ERR-EVID-034] redGreenException 必须由测试角色（req-tester）确认。`);
                        }
                        exception = {
                            reason,
                            minimalSteps: steps,
                            confirmedBy: "req-tester",
                            confirmedAt: nowIso(),
                            ...candidate.residualRisk ? {
                                residualRisk: candidate.residualRisk.trim()
                            } : {}
                        };
                        defect.redGreenException = exception;
                    }
                    if (exception) {
                        if (defect.severity === "blocker") {
                            const accepted = acceptedRawItems(state).some((item)=>item.toLowerCase() === `defect:${defect.id}:red-green-exception`.toLowerCase());
                            if (!accepted) {
                                throw new Error(`[ERR-EVID-034] blocker 缺陷 ${defect.id} 无法自动复现：需真人 resolved ESC acceptedItems 精确包含 defect:${defect.id}:red-green-exception。`);
                            }
                        }
                    } else {
                        throw new Error(`[ERR-EVID-034] 缺陷 ${defect.id}（${defect.severity}）缺少 red-green 链：请先由测试在修复前运行 req_verify(scope="targeted", targets=[${defect.linkedCase ?? "TC-xxx"}], defectId="${defect.id}", phase="pre-fix") 采集红灯证据，或提交 redGreenException（reason/minimalSteps/req-tester 确认）。`);
                    }
                }
            }
            defect.status = "fixed";
            defect.fixedBy = context.agent;
            defect.fixNote = input.note?.trim();
            defect.fixedAt = nowIso();
            defect.verifiedBy = undefined;
            defect.verifiedAt = undefined;
            defect.localVerifiedAt = undefined;
            defect.batchGlobalVerifiedAt = undefined;
            saveDefectSnapshot(controlDir, id, defect.id, afterSnapshot);
            joinDefectBatch(state, defect, context, controlDir, id);
            const suggestionLine = defect.impactSuggestion ? `；影响面建议：${defect.impactSuggestion.suggestedScope}${defect.impactConfirmedBy ? "（已确认）" : "（仅建议，未确认不生效）"}` : "";
            return `缺陷 ${defect.id} 已标记修复（影响面：${impactScope === "local" ? `局部，受影响测试 ${affectedTests.join("、")}` : "全局"}${suggestionLine}），等待测试验证。`;
        }
        if (input.action === "verify") {
            if (defect.status !== "fixed") {
                throw new Error(`缺陷 ${defect.id} 当前状态是 ${defect.status}，不能验证。`);
            }
            const baseCommit = state.baseCommit;
            let current = "";
            if (baseCommit) {
                try {
                    current = codeFingerprint(state.codeDir, baseCommit);
                } catch (error) {
                    throw new Error(`无法计算代码指纹，不能验证回归：${error.message}`);
                }
            }
            let slotCtx;
            try {
                slotCtx = changeFingerprintMode(state) === "slots" ? slotContextForState(state) : undefined;
            } catch  {
                slotCtx = undefined;
            }
            const effective = effectivePolicy(state, context.config);
            if (input.executionPathConfirmed !== undefined) {
                if (typeof input.executionPathConfirmed !== "boolean") {
                    throw new Error("executionPathConfirmed 必须是布尔值。");
                }
                defect.executionPathConfirmed = input.executionPathConfirmed;
                defect.executionPathConfirmedBy = context.agent;
                defect.executionPathConfirmedAt = nowIso();
                if (input.executionPathConfirmed === true) defect.touchesExecutionPath = true;
            }
            if (input.impactAnalysis !== undefined) defect.impactAnalysis = input.impactAnalysis.trim();
            if (input.confirmImpact === true && !defect.impactConfirmedBy && defect.impactSuggestion?.suggestedScope === "local" && (defect.impactScope ?? "global") === "global") {
                defect.impactScope = "local";
                if ((defect.affectedTests ?? []).length === 0) {
                    defect.affectedTests = [
                        ...defect.impactSuggestion.affectedTests
                    ];
                }
                defect.impactConfirmedBy = context.agent;
                defect.impactConfirmedAt = nowIso();
            }
            const blocker = defectRegressionLayeredBlocker(defect, state.evidence, current, baseCommit, slotCtx, effective.defectPolicy);
            if (blocker) throw new Error(blocker);
            const applicable = applicableNfrRequirements(state);
            const proposed = defect.nfrScope?.affectedNfrIds ?? defect.affectedNfrIds;
            let confirmedIds;
            let confirmedBasis = input.affectedNfrBasis?.trim();
            if (input.affectedNfrIds !== undefined) {
                if (!Array.isArray(input.affectedNfrIds)) {
                    throw new Error("affectedNfrIds 必须是 NFR-ID 字符串数组。");
                }
                const normalized = normalizeNfrScopeIds(state, input.affectedNfrIds);
                if (normalized.unknown.length > 0) {
                    throw new Error(`[ERR-NFR-051] 缺陷 ${defect.id} 的 affectedNfrIds 含未知/不适用 NFR：${normalized.unknown.join("、")}。`);
                }
                if (proposed && proposed.length > 0) {
                    const lost = proposed.filter((id)=>!normalized.ids.includes(id));
                    const lostReleaseBlocker = lost.filter((id)=>{
                        const req = applicable.requirements.find((item)=>(item.nfrId || item.indicator) === id);
                        return req?.priority === "release-blocker";
                    });
                    if (lostReleaseBlocker.length > 0) {
                        throw new Error(`[ERR-NFR-051] 缺陷 ${defect.id} 测试确认不能删除 release-blocker 触发（${lostReleaseBlocker.join("、")}）。`);
                    }
                    if (lost.length > 0 && !confirmedBasis) {
                        throw new Error(`[ERR-NFR-051] 缺陷 ${defect.id} 缩窄 affectedNfrIds（移除 ${lost.join("、")}）必须提供 affectedNfrBasis 依据。`);
                    }
                }
                confirmedIds = normalized.ids;
            } else if (proposed) {
                confirmedIds = proposed;
            } else {
                const scope = defectAffectedNfrIds(state, defect);
                confirmedIds = scope.ids;
                if (scope.expanded) confirmedBasis = confirmedBasis || "无法判定：扩展为全部相关/适用 NFR";
            }
            if (!confirmedBasis && defect.nfrScope?.affectedNfrBasis) {
                confirmedBasis = defect.nfrScope.affectedNfrBasis;
            }
            defect.affectedNfrIds = confirmedIds;
            defect.nfrScope = {
                ...defect.nfrScope ?? {},
                affectedNfrIds: confirmedIds,
                ...confirmedBasis ? {
                    affectedNfrBasis: confirmedBasis
                } : {},
                nfrImpactConfirmedBy: context.agent,
                nfrImpactConfirmedAt: nowIso()
            };
            const nfrBlockers = defectNfrEvidenceBlockers(state, defect, current, {
                slotCtx
            });
            if (nfrBlockers.length > 0) {
                throw new Error(nfrBlockers.map((item)=>`[${item.code}] ${item.message}`).join("\n"));
            }
            if (effective.defectPolicy !== "strict" && defectRequiresNfrEvidence(state, defect, effective.defectPolicy) && confirmedIds.length === 0) {
                const nfrBlocker = defectNfrEvidenceBlocker(defect, state.evidence, current, true, slotCtx);
                if (nfrBlocker) throw new Error(`[ERR-NFR-021] ${nfrBlocker}`);
            }
            if (isWorkflowV2(state) && hasDesignArtifacts(state)) {
                const chain = defect.redGreen;
                if (chain) {
                    const pre = state.evidence.find((entry)=>entry.id === chain.preFixEvidenceId);
                    if (!pre || pre.phase !== "pre-fix" || pre.exitCode === 0 || pre.fingerprint !== chain.preFixFingerprint || pre.defectId !== defect.id && !(pre.defectIds ?? []).includes(defect.id)) {
                        throw new Error(`[ERR-EVID-034] 缺陷 ${defect.id} 的 red-green 红灯证据无效（不存在/非 pre-fix/exit=0/指纹不符/未绑定本缺陷）。`);
                    }
                    const tcId = chain.reproTcId;
                    const mapsTcPass = (ev)=>(ev.testCases ?? []).includes(tcId) || (ev.parsedSummary?.cases ?? []).some((item)=>[
                                item.id,
                                item.name,
                                item.file
                            ].some((value)=>typeof value === "string" && tcIdMatches(value, tcId)) && item.status === "passed");
                    const green = state.evidence.filter((ev)=>!ev.baseline && ev.exitCode === 0 && evidenceScope(ev) === "targeted" && (!defect.fixedAt || ev.at >= defect.fixedAt) && evidenceSlotFresh(ev, "targeted", current, slotCtx) && (targetCovers(ev.targets ?? [], tcId) || mapsTcPass(ev)));
                    if (green.length === 0) {
                        throw new Error(`[ERR-EVID-035] 缺陷 ${defect.id} red-green 链缺少修复后同一复现 TC ${tcId} 的通过证据（targeted、当前指纹、覆盖该 TC）。`);
                    }
                    if (state.testPlanFrozenTcIds?.length && !state.testPlanFrozenTcIds.includes(tcId)) {
                        throw new Error(`[ERR-EVID-035] 缺陷 ${defect.id} 的复现 TC ${tcId} 不在冻结测试计划中：回归测试必须保留在长期测试集。`);
                    }
                } else if (defect.redGreenException) {
                    const exception = defect.redGreenException;
                    if (!exception.reason?.trim() || !exception.minimalSteps?.trim() || exception.confirmedBy !== "req-tester") {
                        throw new Error(`[ERR-EVID-034] 缺陷 ${defect.id} 的 redGreenException 不完整（reason/minimalSteps/req-tester 确认）。`);
                    }
                    if (defect.severity === "blocker" && !acceptedRawItems(state).some((item)=>item.toLowerCase() === `defect:${defect.id}:red-green-exception`.toLowerCase())) {
                        throw new Error(`[ERR-EVID-034] blocker 缺陷 ${defect.id} 的无法复现例外缺少真人 acceptedItems defect:${defect.id}:red-green-exception。`);
                    }
                } else if (defect.severity === "blocker" || defect.severity === "major") {
                    throw new Error(`[ERR-EVID-034] 缺陷 ${defect.id} 缺少 red-green 链或无法复现例外。`);
                }
            }
            defect.status = "verified";
            defect.verifiedBy = context.agent;
            defect.verifiedAt = nowIso();
            let batch = batchOfDefect(state, defect.id);
            if (!batch) {
                batch = joinDefectBatch(state, defect, context, controlDir, id);
            }
            defect.localVerifiedAt = nowIso();
            defect.batchId = batch.id;
            const item = batch.items.find((entry)=>entry.ref === defect.id && entry.kind === "defect");
            if (item) {
                item.localVerifiedAt = defect.localVerifiedAt;
                const coveredGlobally = Boolean(batch.globalCompletedAt) && batch.globalFingerprint === current && (batch.coveredDefectIds ?? []).includes(defect.id);
                if (coveredGlobally) {
                    item.status = "globally-verified";
                    item.globalVerifiedAt = batch.globalCompletedAt;
                    defect.batchGlobalVerifiedAt = batch.globalCompletedAt;
                } else {
                    item.status = "local-verified";
                }
            }
            if (batch.globalCompletedAt && batch.globalFingerprint === current) {
                closeBatchIfDone(state, batch);
            }
            const all = [
                ...state.evidence
            ].filter((item)=>!item.baseline && evidenceSlotFresh(item, evidenceScope(item) === "targeted" ? "targeted" : "functional", current, slotCtx) && (!defect.fixedAt || item.at >= defect.fixedAt)).sort((a, b)=>a.at.localeCompare(b.at));
            const local = all.filter((item)=>evidenceScope(item) === "targeted").at(-1);
            const global = all.filter((item)=>evidenceScope(item) === "global").at(-1);
            defect.localVerifiedAt = defect.localVerifiedAt ?? nowIso();
            return `缺陷 ${defect.id} 已验证关闭（${defect.impactScope === "local" ? `局部证据 ${local?.id ?? "无"}，` : ""}全局证据 ${global?.id ?? "无"}；批次 ${batch.id} 状态：${defect.batchGlobalVerifiedAt ? "批次全局完成" : "局部已验证"}）。`;
        }
        if (!input.rejectionReason?.trim()) {
            throw new Error("拒绝缺陷必须填写理由。");
        }
        defect.status = "rejected";
        defect.rejectionReason = input.rejectionReason.trim();
        defect.verifiedBy = context.agent;
        defect.verifiedAt = nowIso();
        {
            const batch = batchOfDefect(state, defect.id);
            const item = batch?.items.find((entry)=>entry.ref === defect.id && entry.kind === "defect");
            if (item) item.status = "rejected";
            if (batch) closeBatchIfDone(state, batch);
            if (batch?.closedAt) {
                emitBatchEvent(controlDir, id, state, "batch.closed", {
                    batchId: batch.id,
                    kind: batch.kind,
                    items: batch.items.map((entry)=>entry.ref)
                });
            }
        }
        return `缺陷 ${defect.id} 已拒绝，理由已记录。`;
    });
}
