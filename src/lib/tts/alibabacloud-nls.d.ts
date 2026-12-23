declare module "alibabacloud-nls" {
    export type SpeechSynthesizerConfig = {
        url: string;
        appkey: string;
        token: string;
    };

    export class SpeechSynthesizer {
        constructor(config: SpeechSynthesizerConfig, enableRealTime?: boolean);
        defaultStartParams(voice?: string): Record<string, unknown>;
        on(event: "data", handler: (data: Buffer) => void): void;
        on(event: "meta", handler: (message: string) => void): void;
        on(event: "completed", handler: (message: string) => void): void;
        on(event: "failed", handler: (message: string) => void): void;
        on(event: "closed", handler: () => void): void;
        start(param: Record<string, unknown>, enablePing?: boolean, pingInterval?: number): Promise<string>;
        shutdown(): void;
    }
}
