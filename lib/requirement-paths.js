import path from "node:path";
import { ARTIFACT_FILE } from "./constants.js";
import { resolveInside } from "./paths.js";
import { assertRequirementId } from "./util.js";
export function requirementsRoot(controlDir) {
    return path.join(path.resolve(controlDir), ".requirements");
}
export function requirementDir(controlDir, id) {
    assertRequirementId(id);
    return resolveInside(requirementsRoot(controlDir), id).absolute;
}
export function requirementFile(controlDir, id, file) {
    return resolveInside(requirementDir(controlDir, id), file).absolute;
}
export function stateFile(controlDir, id) {
    return requirementFile(controlDir, id, "state.json");
}
export function eventsFile(controlDir, id) {
    return requirementFile(controlDir, id, "events.jsonl");
}
export function artifactFile(controlDir, id, kind) {
    return requirementFile(controlDir, id, ARTIFACT_FILE[kind]);
}
export function docsArchiveDir(controlDir, id) {
    assertRequirementId(id);
    return resolveInside(path.join(path.resolve(controlDir), "docs"), id).absolute;
}
