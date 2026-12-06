import {logError, logMessage} from "./utils";
import {observeOpenChat} from "./chat";

async function main(): Promise<void> {
    logMessage('запущен');

    // запустить наблюдение за чатами
    void observeOpenChat();
}

void main().catch(logError);

// чистим кеш при старте, чтобы повторно отправлять уже загруженные картинки после рефреша страницы,
// второй раз в базу они не добавятся
GM_deleteValues(GM_listValues());
