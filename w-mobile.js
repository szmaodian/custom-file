// WhatsApp Web 移动端适配脚本

(function() {
    'use strict';

    let isInChat = false;
    let backButton = null;
    let observer = null;
    let initialViewportHeight = window.innerHeight;
    let pendingChatOpen = false;
    let listTouchStart = null;
    let isInChannel = false;
    let lastNavigationTime = 0;
    let isNavigatingBack = false;
    let channelBackGuard = 0;  // 频道返回后的防护时间戳，防止短时间内重新检测为频道
    let channelAutoEntryBlocked = false;  // 频道返回后阻止自动重入，直到用户主动点击新频道

    // 跳过"下载 WhatsApp"中间页，自动进入 Web 版
    function skipDownloadPage() {
        var selectors = [
            'a[href*="web.whatsapp.com"]',
            '[data-testid="intro-md-beta-cta-button"]',
            'button[class*="landing"]',
            '.landing-main button',
            'a[class*="web"]'
        ];

        for (var i = 0; i < selectors.length; i++) {
            var btn = document.querySelector(selectors[i]);
            if (btn) {
                btn.click();
                return true;
            }
        }

        var links = document.querySelectorAll('a, button, span');
        for (var j = 0; j < links.length; j++) {
            var text = links[j].textContent || '';
            if (text.includes('WhatsApp Web') ||
                text.includes('use WhatsApp Web') ||
                text.includes('继续') ||
                text.includes('浏览器')) {
                links[j].click();
                return true;
            }
        }

        return false;
    }

    // 监听并跳过下载页
    function setupDownloadPageSkipper() {
        if (skipDownloadPage()) return;

        var skipObserver = new MutationObserver(function() {
            if (skipDownloadPage()) {
                skipObserver.disconnect();
            }
        });

        skipObserver.observe(document.body || document.documentElement, {
            childList: true,
            subtree: true
        });

        setTimeout(function() {
            skipObserver.disconnect();
        }, 5000);
    }

    // 设置 CSS 变量来存储真实的视口高度
    function setViewportHeight() {
        const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        document.documentElement.style.setProperty('--app-height', vh + 'px');
        document.documentElement.style.setProperty('--viewport-height', vh + 'px');
    }

    // 处理视口变化（键盘弹出/收起）
    function handleViewportResize() {
        setViewportHeight();
    }

    // 初始化视口监听
    function initViewportHandler() {
        initialViewportHeight = window.innerHeight;
        setViewportHeight();

        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', handleViewportResize);
        }

        window.addEventListener('resize', function() {
            initialViewportHeight = Math.max(initialViewportHeight, window.innerHeight);
            setViewportHeight();
        });
    }

    function getChatPanel() {
        return document.querySelector('#main');
    }

    function getChatWrapper() {
        var side = document.querySelector('#side');
        if (side && side.parentElement && side.parentElement.nextElementSibling) {
            var wrapper = side.parentElement.nextElementSibling;
            wrapper.classList.add('mobile-chat-wrapper');
            return wrapper;
        }

        var main = getChatPanel();
        if (main && main.parentElement) {
            var wrapper = main.parentElement;
            wrapper.classList.add('mobile-chat-wrapper');
            return wrapper;
        }

        return null;
    }

    function isElementVisible(element) {
        if (!element) return false;

        var style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return false;
        }

        var rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function hasDrawerMiddlePreview(drawerMiddle) {
        if (!drawerMiddle) return false;

        var previewHost = drawerMiddle.querySelector('span > div[tabindex="-1"]');
        return !!(previewHost && previewHost.children && previewHost.children.length > 0);
    }

    function hasBlockingDialog(drawerMiddle) {
        var dialogs = document.querySelectorAll('[role="dialog"], [aria-modal="true"]');
        for (var i = 0; i < dialogs.length; i++) {
            var dialog = dialogs[i];
            if (!isElementVisible(dialog)) continue;
            if (drawerMiddle && drawerMiddle.contains(dialog)) continue;
            return true;
        }
        return false;
    }

    function shouldElevateDrawerMiddle(drawerMiddle) {
        return hasDrawerMiddlePreview(drawerMiddle) && !hasBlockingDialog(drawerMiddle);
    }

    function findPreviewCloseButton(drawerMiddle) {
        if (!drawerMiddle) return null;

        var selectors = [
            '[aria-label="关闭"]',
            '[aria-label="Close"]',
            '[title="关闭"]',
            '[title="Close"]',
            '[data-icon="x"]',
            '[data-testid="x"]',
            '[data-testid="x-alt"]',
            'header button',
            'header [role="button"]'
        ];

        for (var i = 0; i < selectors.length; i++) {
            var button = drawerMiddle.querySelector(selectors[i]);
            if (button && button.id !== 'mobile-back-btn' && isElementVisible(button)) {
                return button;
            }
        }

        return null;
    }

    function syncDrawerMiddleLayer() {
        var drawerMiddle = document.querySelector('[data-testid="drawer-middle"]');
        if (!drawerMiddle) return;

        if (shouldElevateDrawerMiddle(drawerMiddle)) {
            drawerMiddle.classList.add('drawer-middle-elevated');
        } else {
            drawerMiddle.classList.remove('drawer-middle-elevated');
        }
    }

    // 创建返回按钮
    function createBackButton() {
        if (backButton) return backButton;

        backButton = document.createElement('button');
        backButton.id = 'mobile-back-btn';
        backButton.innerHTML =
            '<svg viewBox="0 0 24 24">' +
                '<path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/>' +
            '</svg>';
        backButton.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            goBack();
        });

        return backButton;
    }

    function getMainConversationTitle() {
        var main = getChatPanel();
        if (!main) return '';

        var header = main.querySelector('header');
        if (!header) return '';

        var titleNode = header.querySelector('[title]') ||
                          header.querySelector('span[dir="auto"]') ||
                          header.querySelector('h1, h2');

        return titleNode ? (titleNode.getAttribute('title') || titleNode.textContent || '').trim() : '';
    }

    function getConversationSignature() {
        var main = getChatPanel();
        if (!main) return '';

        var title = getMainConversationTitle();
        var composer = main.querySelector('[contenteditable="true"][data-tab]');
        var messageNode = main.querySelector(
            '[data-testid="conversation-panel-messages"] [data-id], ' +
            '[role="application"] [data-id], ' +
            '[aria-label*="消息"] [data-id], ' +
            '[aria-label*="message"] [data-id]'
        );

        return [
            title,
            composer ? 'composer' : '',
            messageNode ? (messageNode.getAttribute('data-id') || '') : ''
        ].filter(Boolean).join('|');
    }


    function hasActiveConversation() {
        return !!getConversationSignature();
    }

    function isPlaceholderPane() {
        var main = getChatPanel();
        if (!main) return true;

        var text = (main.textContent || '').trim();
        return text.includes('WhatsApp Business 网页版') ||
               text.includes('壮大、整理和管理你的商业账户') ||
               text.includes('你的私人消息已进行端到端加密');
    }

    function showChatPane() {
        var chatWrapper = getChatWrapper();
        if (!chatWrapper) return;

        if (isPlaceholderPane()) return;

        chatWrapper.classList.add('chat-active');
        chatWrapper.style.position = 'fixed';
        chatWrapper.style.left = '0';
        chatWrapper.style.top = '0';
        chatWrapper.style.bottom = '0';
        chatWrapper.style.width = '100vw';
        chatWrapper.style.zIndex = '300';
        chatWrapper.style.display = 'flex';
        chatWrapper.style.flexDirection = 'column';
        isInChat = true;
        addBackButtonToHeader();
    }

    // 返回聊天列表
    function goBack() {
        var drawerMiddle = document.querySelector('[data-testid="drawer-middle"]');
        if (hasDrawerMiddlePreview(drawerMiddle)) {
            var closeButton = findPreviewCloseButton(drawerMiddle);
            if (closeButton) {
                drawerMiddle.classList.remove('drawer-middle-elevated');
                closeButton.click();
                return;
            }
        }

        var chatWrapper = getChatWrapper();
        pendingChatOpen = false;

        // 频道返回：尝试点击 WA 自带的返回按钮以导航回频道列表
        if (isInChannel) {
            isInChannel = false;
            isInChat = false;
            isNavigatingBack = true;
            channelBackGuard = Date.now();
            channelAutoEntryBlocked = true;
            setTimeout(function() {
                isNavigatingBack = false;
            }, 5000);

            var main = getChatPanel();
            if (main) {
                var waBackBtn = main.querySelector(
                    'header [data-testid="back"], ' +
                    'header [data-testid="x"], ' +
                    'header [data-testid="x-alt"], ' +
                    'header [data-icon="back"], ' +
                    'header [data-icon="x"], ' +
                    'header [aria-label="Back"], ' +
                    'header [aria-label="返回"]'
                );
                if (waBackBtn && waBackBtn.id !== 'mobile-back-btn') {
                    waBackBtn.click();
                }
            }
        }

        lastNavigationTime = Date.now();
        if (chatWrapper) {
            chatWrapper.classList.remove('chat-active');
            chatWrapper.style.position = '';
            chatWrapper.style.left = '';
            chatWrapper.style.top = '';
            chatWrapper.style.bottom = '';
            chatWrapper.style.width = '';
            chatWrapper.style.zIndex = '';
            chatWrapper.style.display = '';
            chatWrapper.style.flexDirection = '';
            isInChat = false;
        }
    }

    // 进入聊天
    function enterChat() {
        showChatPane();
    }

    // 添加返回按钮到 header
    function addBackButtonToHeader() {
        var header = document.querySelector('#main header');
        if (header && !header.querySelector('#mobile-back-btn')) {
            var btn = createBackButton();
            header.insertBefore(btn, header.firstChild);
        }
    }

    function findChatItem(target) {
        if (!target || !target.closest) return null;
        return target.closest('#pane-side [role="row"]') ||
               target.closest('#pane-side [role="listitem"]') ||
               target.closest('#pane-side [data-id]') ||
               target.closest('[data-testid="newsletter-tab-newsletter-cell"]');
    }

    function dispatchClickFromTouch(touch) {
        if (!touch) return;

        var target = document.elementFromPoint(touch.clientX, touch.clientY);
        if (!target) return;

        target.dispatchEvent(new MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: touch.clientX,
            clientY: touch.clientY
        }));
        target.dispatchEvent(new MouseEvent('mouseup', {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: touch.clientX,
            clientY: touch.clientY
        }));
        target.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: touch.clientX,
            clientY: touch.clientY
        }));
    }

    // 监听聊天列表点击
    function setupChatListClickListener() {
        var paneContacts = document.querySelector('#pane-side');
        if (!paneContacts || paneContacts.hasAttribute('data-listener-added')) return;

        paneContacts.setAttribute('data-listener-added', 'true');

        paneContacts.addEventListener('touchstart', function(e) {
            var touch = e.touches && e.touches[0] ? e.touches[0] : null;
            listTouchStart = touch ? { x: touch.clientX, y: touch.clientY } : null;
        }, true);

        paneContacts.addEventListener('touchend', function(e) {
            var chatItem = findChatItem(e.target);
            if (!chatItem) return;

            var touch = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0] : null;
            var moved = touch && listTouchStart
                ? Math.hypot(touch.clientX - listTouchStart.x, touch.clientY - listTouchStart.y)
                : 0;

            listTouchStart = null;

            if (moved > 12) return;

            dispatchClickFromTouch(touch);
            pendingChatOpen = true;
        }, true);

        paneContacts.addEventListener('click', function(e) {
            var chatItem = findChatItem(e.target);
            if (!chatItem) return;

            pendingChatOpen = true;
            channelAutoEntryBlocked = false;
            isNavigatingBack = false;
        }, true);
    }

    // 监听频道列表点击（频道列表可能不在 #pane-side 内）
    function setupChannelListClickListener() {
        if (document.body.hasAttribute('data-channel-listener-added')) return;
        document.body.setAttribute('data-channel-listener-added', 'true');

        function isChannelCell(target) {
            if (!target || !target.closest) return false;
            return target.closest('[data-testid="newsletter-tab-newsletter-cell"]') ||
                   target.closest('[data-testid="newsletter-recommended-item"]');
        }

        document.body.addEventListener('click', function(e) {
            if (!isChannelCell(e.target)) return;

            pendingChatOpen = true;
            channelAutoEntryBlocked = false;
            isNavigatingBack = false;
        }, true);

        document.body.addEventListener('touchend', function(e) {
            if (!isChannelCell(e.target)) return;

            // 已关注频道需要合成点击才能一次进入
            if (e.target.closest('[data-testid="newsletter-tab-newsletter-cell"]')) {
                var touch = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0] : null;
                if (touch) {
                    dispatchClickFromTouch(touch);
                }
            }
            pendingChatOpen = true;
            channelAutoEntryBlocked = false;
            isNavigatingBack = false;
        }, true);
    }

    // 检测是否在频道详情视图
    function hasActiveChannel() {
        // 频道返回后阻止自动重入
        if (channelAutoEntryBlocked) return false;

        // 频道返回后的防护窗口期内不再检测
        if (Date.now() - channelBackGuard < 5000) return false;

        var main = getChatPanel();
        if (!main) return false;
        if (isPlaceholderPane()) return false;

        var title = getMainConversationTitle();
        if (!title) return false;

        // 有消息输入框则是普通聊天，不是频道
        var hasComposer = !!main.querySelector('[contenteditable="true"]');
        if (hasComposer) return false;

        // 检查是否有消息内容区域（确保不是空状态）
        var contentArea = main.querySelector(
            '[data-testid="conversation-panel-messages"], ' +
            '[role="application"]'
        );
        if (!contentArea) return false;

        return true;
    }

    // 监听 DOM 变化
    function setupObserver() {
        observer = new MutationObserver(function() {
            // 移除 hover tooltip（aria-describedby）
            removeTooltips();

            if (pendingChatOpen && !isNavigatingBack && hasActiveConversation() && !isPlaceholderPane()) {
                pendingChatOpen = false;
                // 判断是否为频道（无输入框）
                var main = getChatPanel();
                if (main && !main.querySelector('[contenteditable="true"]')) {
                    isInChannel = true;
                }
                showChatPane();
            }

            // 检测频道详情视图并全屏展示（类似聊天页行为）
            if (!isInChat && !isNavigatingBack && (Date.now() - lastNavigationTime > 300) && hasActiveChannel()) {
                pendingChatOpen = false;
                isInChannel = true;
                showChatPane();
            }

            syncDrawerMiddleLayer();

            var chatWrapper = getChatWrapper();
            var header = document.querySelector('#main header');

            if (chatWrapper && header && isInChat && !header.querySelector('#mobile-back-btn')) {
                addBackButtonToHeader();
            }

            var paneContacts = document.querySelector('#pane-side');
            if (paneContacts) {
                setupChatListClickListener();
            }
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

    // 移除 hover tooltip 的通用方法
    function removeTooltips() {
        // 1. 隐藏所有 aria-describedby 关联的 tooltip 元素
        var described = document.querySelectorAll('[aria-describedby]');
        for (var i = 0; i < described.length; i++) {
            var el = described[i];
            var id = el.getAttribute('aria-describedby');
            if (id) {
                var tooltip = document.getElementById(id);
                if (tooltip) {
                    tooltip.style.display = 'none';
                }
            }
        }

        // 2. 直接隐藏常见的 tooltip 类名元素（覆盖更多机型的 DOM 变化）
        var tooltipClasses = [
            '[class*="tooltip"]',
            '[class*="Tooltip"]',
            '[class*="popover"]',
            '[class*="Popover"]',
            '[class*="hint"]',
            '[class*="Hint"]'
        ];
        for (var c = 0; c < tooltipClasses.length; c++) {
            var els = document.querySelectorAll(tooltipClasses[c]);
            for (var k = 0; k < els.length; k++) {
                els[k].style.display = 'none';
            }
        }

        // 3. 隐藏通过 title 属性显示的原生 tooltip
        var titled = document.querySelectorAll('[data-testid="pane-side"] [title]');
        for (var t = 0; t < titled.length; t++) {
            titled[t].removeAttribute('title');
        }
    }

    // 处理浏览器后退
    window.addEventListener('popstate', function() {
        if (isInChat) {
            goBack();
        }
    });

    // 初始化
    function init() {
        removeTooltips();
        initViewportHandler();
        setupObserver();
        setupChatListClickListener();
        setupChannelListClickListener();

        if (getChatWrapper() && hasActiveConversation()) {
            enterChat();
        }

        syncDrawerMiddleLayer();
    }

    // 尽早启动下载页跳过逻辑
    if (document.body) {
        setupDownloadPageSkipper();
    } else {
        document.addEventListener('DOMContentLoaded', setupDownloadPageSkipper);
    }

    // 等待页面加载完成
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() {
            setTimeout(init, 2000);
        });
    } else {
        setTimeout(init, 2000);
    }
})();
