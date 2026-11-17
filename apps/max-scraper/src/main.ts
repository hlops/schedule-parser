import {logError, logMessage} from "./utils";
import {observeOpenChat} from "./chat";

async function main(): Promise<void> {
    logMessage('запущен');

    // запустить наблюдение за чатами
    void observeOpenChat();
}

void main().catch(logError);

GM_deleteValues(GM_listValues());
