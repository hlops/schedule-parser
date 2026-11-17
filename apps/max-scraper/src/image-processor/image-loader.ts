import {arrayBufferToBase64, GM_xmlhttpRequestPromise, logMessage} from "../utils";
import type {TLoadedValue} from "./types";

async function loadImageWithHash(url: string): Promise<TLoadedValue> {
    const response = await GM_xmlhttpRequestPromise({
        method: 'GET',
        url,
        responseType: 'blob',
    });

    const blob = response.response;
    const arrayBuffer = await blob.arrayBuffer();

    const [digest] = await Promise.all([
        crypto.subtle.digest('SHA-256', arrayBuffer),
    ]);

    return {
        status: 'loaded',
        base64Data: arrayBufferToBase64(arrayBuffer),
        mimeType: blob.type || 'image/jpeg',
        hash: [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join(''),
        time: Date.now(),
    };
}

export const loadImage = async (imageSrc = '') => {
    const url = imageSrc.split('&', 1)[0];
    logMessage('processImage', url);
    if (url) {
        const value = await loadImageWithHash(url);
        if (!GM_getValue(value.hash)) {
            logMessage('новая картинка', url);
            GM_setValue(value.hash, value);
            GM_xmlhttpRequest({
                url: "process.env.PARSER_API_URL/api/images/base64",
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                data: JSON.stringify({
                    base64Data: value.base64Data,
                    mimeType: value.mimeType,
                })
            })
        }
    }
}
