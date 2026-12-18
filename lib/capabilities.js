import { existsSync } from "node:fs";
import path from "node:path";
import { sha256 } from "./util.js";
function candidateExists(env, candidate) {
    try {
        return (env.exists ?? ((value)=>existsSync(value)))(candidate);
    } catch  {
        return false;
    }
}
function browserExecutableNames(platform) {
    if (platform === "win32") {
        return [
            "chrome.exe",
            "msedge.exe",
            "chromium.exe"
        ];
    }
    if (platform === "darwin") {
        return [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/opt/homebrew/bin/chromium"
        ];
    }
    return [
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/microsoft-edge"
    ];
}
function commonBrowserCandidates(platform, env) {
    if (platform === "win32") {
        const programFiles = env.ProgramFiles ?? "C:\\Program Files";
        const programFilesX86 = env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
        const localAppData = env.LOCALAPPDATA ?? "";
        return [
            path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
            path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
            path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
            path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
            ...localAppData ? [
                path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
                path.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe")
            ] : []
        ];
    }
    return browserExecutableNames(platform);
}
function pathCandidates(platform, env) {
    const pathValue = env.PATH ?? env.Path ?? "";
    const dirs = pathValue.split(path.delimiter).filter(Boolean);
    const names = platform === "win32" ? [
        "chrome.exe",
        "msedge.exe",
        "chromium.exe"
    ] : [
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "msedge",
        "microsoft-edge"
    ];
    return dirs.flatMap((dir)=>names.map((name)=>path.join(dir, name)));
}
function toolCandidates(name, platform, env) {
    const pathValue = env.PATH ?? env.Path ?? "";
    const dirs = pathValue.split(path.delimiter).filter(Boolean);
    const exts = platform === "win32" ? [
        ".exe",
        ".cmd",
        ".bat",
        ""
    ] : [
        ""
    ];
    const out = [];
    for (const dir of dirs){
        for (const ext of exts)out.push(path.join(dir, `${name}${ext}`));
    }
    return out;
}
export function detectCapabilities(state, probe = {}) {
    const platform = probe.platform ?? process.platform;
    const env = probe.env ?? process.env;
    const tried = [];
    let browser = {
        available: false,
        tried
    };
    const checkPath = (candidate, source, name)=>{
        tried.push(candidate);
        if (!candidate || !candidateExists(probe, candidate)) return false;
        browser = {
            available: true,
            ...name ? {
                name
            } : {},
            path: candidate,
            source,
            tried
        };
        return true;
    };
    const configured = state?.config?.smokeSettings?.browserPath;
    if (configured) {
        checkPath(configured, "config", path.basename(configured));
        if (!browser.available) {
            browser.reason = `配置的 smokeSettings.browserPath 不存在：${configured}`;
        }
    }
    if (!browser.available) {
        for (const key of [
            "BROWSER_PATH",
            "CHROME_PATH",
            "PUPPETEER_EXECUTABLE_PATH"
        ]){
            const value = env[key];
            if (value && checkPath(value, "env", path.basename(value))) break;
        }
    }
    const playwrightInstalled = state?.codeDir !== undefined && candidateExists(probe, path.join(state.codeDir, "node_modules", "playwright"));
    if (!browser.available && playwrightInstalled) {
        const cacheRoot = env.PLAYWRIGHT_BROWSERS_PATH ?? env.LOCALAPPDATA ? path.join(env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(env.LOCALAPPDATA ?? "", "ms-playwright")) : path.join(env.HOME ?? env.USERPROFILE ?? "", ".cache", "ms-playwright");
        tried.push(cacheRoot);
        const names = platform === "win32" ? [
            "chrome.exe",
            "msedge.exe",
            "headless_shell.exe"
        ] : [
            "chrome",
            "headless_shell",
            "msedge"
        ];
        let found = false;
        for (const name of names){
            const candidate = path.join(cacheRoot, name);
            if (checkPath(candidate, "playwright", name)) {
                found = true;
                break;
            }
        }
        if (!found) {
            browser = {
                available: false,
                source: "playwright",
                tried,
                reason: "Playwright 已安装但未发现浏览器二进制（提示：在具备网络的环境执行 npx playwright install chromium；插件不会自动安装/下载）"
            };
        }
    }
    if (!browser.available) {
        for (const candidate of pathCandidates(platform, env)){
            if (checkPath(candidate, "path", path.basename(candidate))) break;
        }
    }
    if (!browser.available) {
        for (const candidate of commonBrowserCandidates(platform, env)){
            if (checkPath(candidate, "common", path.basename(candidate))) break;
        }
    }
    if (!browser.available && !browser.reason) {
        browser.reason = `未探测到可用浏览器（已尝试 ${tried.length} 个候选路径；可用 smokeSettings.browserPath 显式指定）`;
    }
    browser.tried = tried;
    const tools = {};
    for (const name of [
        "node",
        "npm",
        "npx",
        "python"
    ]){
        const candidates = toolCandidates(name, platform, env);
        const found = candidates.find((candidate)=>candidateExists(probe, candidate));
        tools[name] = found ? {
            available: true,
            path: found
        } : {
            available: false
        };
    }
    if (!tools.python?.available) {
        for (const alias of [
            "python3",
            "py"
        ]){
            const found = toolCandidates(alias, platform, env).find((candidate)=>candidateExists(probe, candidate));
            if (found) {
                tools.python = {
                    available: true,
                    path: found,
                    aliasOf: alias
                };
                break;
            }
        }
    }
    const settings = state?.config?.smokeSettings ?? {};
    const signature = sha256(JSON.stringify({
        platform,
        PATH: env.PATH ?? env.Path ?? "",
        BROWSER_PATH: env.BROWSER_PATH ?? "",
        CHROME_PATH: env.CHROME_PATH ?? "",
        PUPPETEER_EXECUTABLE_PATH: env.PUPPETEER_EXECUTABLE_PATH ?? "",
        browserPath: settings.browserPath ?? "",
        browserChannel: settings.browserChannel ?? ""
    }));
    const environmentHash = `sha256:${sha256(JSON.stringify({
        platform,
        arch: process.arch,
        node: process.version,
        browser: browser.path ?? ""
    }))}`;
    return {
        platform,
        browser,
        tools,
        environmentHash,
        signature,
        checkedAt: new Date().toISOString(),
        ...browser.source === "playwright" && !browser.available ? {
            notes: [
                "Playwright 已安装但浏览器未下载（只读探测，不自动安装）"
            ]
        } : {}
    };
}
export function capabilityDigest(report) {
    return `sha256:${sha256(JSON.stringify({
        platform: report.platform,
        browser: report.browser.path ?? "",
        available: report.browser.available,
        tools: report.tools
    }))}`;
}
export function renderDegradationTemplate(rows) {
    const lines = [
        "## 未覆盖项草稿（系统生成，尚未被真人接受；不得视为已接受）",
        "| 键 | 类型 | 原因 | 影响 | 已由无浏览器层覆盖 | 建议接受条目 | 关联请求 |",
        "|---|---|---|---|---|---|---|",
        ...rows.map((row)=>`| ${row.key} | ${row.kind} | ${row.reason} | ${row.impact} | ${row.coveredBy} | \`${row.suggestedAcceptKey}\` | ${row.requestId ?? "—"} |`),
        "",
        "接受流程（只能由真人在裁决中决定，主控转录；作者/评审自接受无效）：",
        '1) req_escalate({action:"open", topic:"接受真实浏览器渲染未覆盖风险（smoke:browser）", context:"<原因/影响/已覆盖范围>", options:["接受风险并继续","提供浏览器环境后重跑"]})',
        '2) 真人决定后：req_escalate({action:"resolve", escalationId:"ESC-xxx", decision:"<真人原话摘要>", requirementAction:"continue", acceptedItems:["smoke:browser"]})'
    ];
    return lines.join("\n");
}
