import {logError, logMessage} from "./utils";

import {loadImage} from "./image-processor/image-loader";

interface Chat {
    acceptedAvatars?: string[];
    onlySingleImage?: boolean,
    skipRedirected?: boolean,
}

const chats: Record<string, Chat> = {
    '6 А класс СОШ 119': {
        acceptedAvatars: [
            'https://i.oneme.ru/i?r=B1NHQN0Qr3SEKX3_pN0_0pk-ftSzjPoDB8FPa6nz8iW0TQsY63UbQrn22LNhoyggIlNm9nH1xqnHXUZVQMpzO64'
        ],
        onlySingleImage: true,
        skipRedirected: true,
    },
    'Школьное расписание': {}
};

const getMainContent = async () => {
    for (let i = 0; i < 5; i++) {
        const mainContent = document.querySelector('.main .content');

        if (mainContent) {
            return mainContent;
        }

        await new Promise<void>((resolve) => window.setTimeout(resolve, 1000));
    }
}

const isElement = (node?: Node | null): node is HTMLElement => {
    return node?.nodeType === Node.ELEMENT_NODE;
}

const isImageElement = (node?: Node): node is HTMLImageElement => {
    return isElement(node) && node.tagName === 'IMG';
}

const findChat = (title?: string) => {
    if (title) {
        const chatName = Object.keys(chats).find(chatName => title.endsWith(chatName));
        if (chatName) {
            return chats[chatName];
        }
    }
}

/**
 * Наблюдает за открытым чатом.
 */
export const observeOpenChat = async () => {
    const mainContent = await getMainContent();

    if (mainContent) {
        const observer = new MutationObserver((mutations) => {
            const title = document.querySelector('#main-header-title')?.textContent;
            const chat = findChat(title);
            if (chat) {
                mutations.forEach((mutation) => {
                    mutation.addedNodes?.forEach(async (node) => {
                        if (isImageElement(node) && (node.classList.contains('avatarImage'))) {
                            void processAvatarImage(chat, node);
                        }
                    });
                });
            }
        });

        logMessage("установлен обзёрвер на", mainContent);

        observer.observe(mainContent, {childList: true, subtree: true,});
    } else {
        logError('не был найден заголовок чата!')
    }
}

const isAvatarAccepted = (chat: Chat, avatarImg?: Node) => isImageElement(avatarImg) && (!chat.acceptedAvatars || chat.acceptedAvatars.some(url => avatarImg.src?.startsWith(url)));

const processAvatarImage = async (chat: Chat, avatarImg: HTMLImageElement) => {
    if (isAvatarAccepted(chat, avatarImg)) {
        const item = avatarImg.closest('.item');
        if (isElement(item)) {
            await processItemChain(chat, item);
        }
    }
}

const processItemChain = async (chat: Chat, item?: Element | null) => {
    let currentItem = item;
    let avatar: Node | null | undefined;

    do {
        await processItem(chat, currentItem);
        currentItem = currentItem ? currentItem.nextElementSibling : undefined;
        avatar = currentItem?.querySelector('.authorAvatar .avatarImage');
    } while (currentItem && (!avatar || isAvatarAccepted(chat, avatar)));
}

const processItem = async (chat: Chat, item?: Element | null) => {
    if (item) {
        // игнорируем пересланное
        if (chat.skipRedirected && item?.querySelector('.link .mark, .link .author')) {
            return;
        }

        const media = item.querySelector('.media');
        // в сообщении только одна картинка
        if (chat.onlySingleImage && media?.querySelectorAll('img')?.length !== 1) {
            return;
        }

        const images = media?.querySelectorAll('img') || [];
        for (const img of images) {
            await loadImage(img?.src);
        }
    }
}
