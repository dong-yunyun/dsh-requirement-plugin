import { AsyncLocalStorage } from "node:async_hooks";
const storage = new AsyncLocalStorage();
export function currentGateContext() {
    return storage.getStore();
}
export function runWithGateContext(context, fn) {
    return storage.run(context, fn);
}
