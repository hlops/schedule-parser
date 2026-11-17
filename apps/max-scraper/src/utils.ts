
export const logMessage = (...props: any[]) => console.log('[max-scraper]', ...props);

export const logWarning = (...props: any[]) => console.warn('[max-scraper]', ...props);

export const logError = (...props: any[]) => console.error('[max-scraper]', ...props);

export const GM_xmlhttpRequestPromise = <TResponseType extends Tampermonkey.Response<any>>(
    details: Tampermonkey.Request<TResponseType>
): Promise<Tampermonkey.Response<TResponseType>> => new Promise((resolve, reject) => {
    GM_xmlhttpRequest<TResponseType>({
        ...details,
        onload: (response) => resolve(response),
        onerror: (error) => reject(error),
        ontimeout: () => reject(new Error('Request timeout')),
    });
});

export const arrayBufferToBase64 = (buf: ArrayBuffer): string => {
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
};
