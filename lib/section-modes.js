const stack = [
    "legacy"
];
export function getSectionMode() {
    return stack[stack.length - 1] ?? "legacy";
}
export function isEnforcedSections() {
    return getSectionMode() === "enforced";
}
export function withSectionMode(mode, fn) {
    stack.push(mode);
    try {
        return fn();
    } finally{
        stack.pop();
    }
}
