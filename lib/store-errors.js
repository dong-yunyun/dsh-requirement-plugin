export class StoreError extends Error {
    code;
    constructor(code, message){
        super(message.includes(code) ? message : `[${code}] ${message}`);
        this.name = "StoreError";
        this.code = code;
    }
}
