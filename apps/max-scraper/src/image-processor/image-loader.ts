import {arrayBufferToBase64, GM_xmlhttpRequestPromise, logError, logMessage} from "../utils";
import type {TLoadedValue} from "./types";

async function loadImageWithHash(url: string): Promise<TLoadedValue> {
    const response = await GM_xmlhttpRequestPromise({
        method: 'GET',
        url,
        responseType: 'blob',
    });

    if (response.status < 200 || response.status >= 300) {
        throw new Error(`не удалось скачать картинку: HTTP ${response.status}`);
    }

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
    if (!url) {
        return;
    }

    try {
        const value = await loadImageWithHash(url);

        if (GM_getValue(value.hash)) {
            return;
        }

        // Сначала отправляем картинку на сервер и только после успешного ответа
        // запоминаем её. Иначе неудачная отправка навсегда «теряла» изображение.
        const upload = await GM_xmlhttpRequestPromise({
            url: "process.env.PARSER_API_URL/api/images/base64",
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            data: JSON.stringify({
                base64Data: value.base64Data,
                mimeType: value.mimeType,
            })
        });

        if (upload.status < 200 || upload.status >= 300) {
            throw new Error(`сервер вернул HTTP ${upload.status}`);
        }

        logMessage('картинка отправлена', url);
        GM_setValue(value.hash, value);
    } catch (error) {
        logError('не удалось обработать картинку', url, error);
    }
}
