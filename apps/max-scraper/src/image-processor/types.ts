interface TCommonValue {
    error?: unknown;
    time: number;
}

export interface TLoadedValue extends TCommonValue {
    status: 'loaded';
    base64Data: string;
    mimeType: string;
    hash: string;
}

export interface TParsedValue extends TCommonValue {
    status: 'parsed';
    json: string;
}

export interface TFinishedValue extends TCommonValue {
    status: 'finished';
}
