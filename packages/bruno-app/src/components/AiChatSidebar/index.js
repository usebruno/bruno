import React, { useState, useRef, useEffect, useCallback, useMemo, forwardRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  IconX,
  IconPlayerStop,
  IconCheck,
  IconCode,
  IconWand,
  IconCornerDownLeft,
  IconChevronDown,
  IconHistory,
  IconPlus,
  IconTrash,
  IconExternalLink,
  IconLayoutSidebarRightExpand
} from '@tabler/icons';
import IconSparkles from 'components/Icons/IconSparkles';
import get from 'lodash/get';
import find from 'lodash/find';
import MenuDropdown from 'ui/MenuDropdown';
import Button from 'ui/Button';
import { focusTab } from 'providers/ReduxStore/slices/tabs';
import {
  closeAiSidebar,
  popOutAiChat,
  sendAiMessage,
  stopAiStream,
  setChatBinding,
  startNewConversation,
  refreshChatHistory,
  openConversation,
  removeConversation,
  setMessageCodeStatus
} from 'providers/ReduxStore/slices/chat';
import {
  updateAppCode,
  updateRequestTests,
  updateRequestScript,
  updateResponseScript,
  updateRequestDocs,
  updateFolderRequestScript,
  updateFolderResponseScript,
  updateFolderTests,
  updateFolderDocs,
  updateCollectionRequestScript,
  updateCollectionResponseScript,
  updateCollectionTests,
  updateCollectionDocs
} from 'providers/ReduxStore/slices/collections';
import { showAiSidebar, updateIsDragging } from 'providers/ReduxStore/slices/app';
import { findItemInCollection, findItemInCollectionByPathname, isItemAFolder, isItemARequest } from 'utils/collections';
import { buildAiVariablesPayload, buildAiRequestsPayload, formatCopilotMultiplier, getAiStatus } from 'utils/ai';

import StyledWrapper from './StyledWrapper';
import DiffView from './DiffView';
import AssistantCodeBlock from './AssistantCodeBlock';
import { PROCESSING_STAGES, CONTENT_TYPE_LABELS, SUGGESTIONS_BY_TYPE, PLACEHOLDER_BY_TYPE } from './constants';
import { renderMarkdown, parseMessageSegments } from './utils';
import { TypewriterMessage, StreamingText, MarkdownHtml, flushTypewriters, paceTimeline } from './Typewriter';

const SELECTED_MODEL_LS_KEY = 'bruno.ai.chat.selectedModel';
const AUTO_MODEL_ID = '';

const SIDEBAR_WIDTH_LS_KEY = 'bruno.ai.chat.sidebarWidth';
const DEFAULT_SIDEBAR_WIDTH = 420;
const MIN_SIDEBAR_WIDTH = 340;
const MAX_SIDEBAR_WIDTH = 720;

const clampSidebarWidth = (value) =>
  Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, value));

// The docked sidebar and the popout are different subtrees, so switching
// between them remounts this component. Keep the unsent draft here so it
// survives the pop-out/dock transition.
let draftInputCache = '';

const ToolActivityGroup = ({ activities }) => {
  if (!activities?.length) return null;
  const allDone = activities.every((a) => a.done);
  return (
    <div className={`tool-activity-log ${allDone ? 'completed' : ''}`}>
      {activities.map((activity, i) => (
        <div key={i} className={`tool-activity-item ${activity.done ? 'done' : 'active'}`}>
          <span className="tool-activity-indicator">
            {activity.done ? <IconCheck size={10} /> : <span className="tool-activity-spinner" />}
          </span>
          <span>{activity.label}{!activity.done ? '…' : ''}</span>
        </div>
      ))}
    </div>
  );
};

const buildMessageTimeline = (cleanedContent, activities) => {
  if (!activities?.length) {
    return cleanedContent ? [{ type: 'text', content: cleanedContent }] : [];
  }
  if (!cleanedContent) return [{ type: 'tools', activities }];

  const groups = [];
  for (const activity of activities) {
    const offset = Math.min(activity.textOffset || 0, cleanedContent.length);
    const last = groups[groups.length - 1];
    if (last && last.offset === offset) last.activities.push(activity);
    else groups.push({ offset, activities: [activity] });
  }

  const parts = [];
  let cursor = 0;
  for (const group of groups) {
    if (group.offset > cursor) {
      parts.push({ type: 'text', content: cleanedContent.substring(cursor, group.offset) });
    }
    parts.push({ type: 'tools', activities: group.activities });
    cursor = Math.max(cursor, group.offset);
  }
  if (cursor < cleanedContent.length) {
    parts.push({ type: 'text', content: cleanedContent.substring(cursor) });
  }
  return parts;
};

const formatRelativeTime = (timestamp) => {
  if (!timestamp) return '';
  const diff = Date.now() - timestamp;
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return 'just now';
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)}d ago`;
  return new Date(timestamp).toLocaleDateString();
};

const HistoryPopover = ({ items, activeId, onPick, onDelete, onClose }) => {
  const popoverRef = useRef(null);

  useEffect(() => {
    const handleClick = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        onClose();
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    // ownerDocument in the popped-out window the popover
    // lives in a different document than the one this module closed over.
    const doc = popoverRef.current?.ownerDocument || document;
    doc.addEventListener('mousedown', handleClick);
    doc.addEventListener('keydown', handleKey);
    return () => {
      doc.removeEventListener('mousedown', handleClick);
      doc.removeEventListener('keydown', handleKey);
    };
  }, [onClose]);

  return (
    <div className="history-popover" ref={popoverRef} role="menu">
      {items.length === 0 ? (
        <div className="history-popover__empty">No past conversations</div>
      ) : (
        items.map((item) => (
          <div
            key={item.id}
            className={`history-popover__item ${item.id === activeId ? 'is-active' : ''}`}
            role="menuitem"
          >
            <button className="history-popover__title" onClick={() => onPick(item.id)} title={item.title}>
              <span className="history-popover__title-text">{item.title || '(untitled)'}</span>
              <span className="history-popover__meta">{formatRelativeTime(item.updatedAt)}</span>
            </button>
            <button
              className="history-popover__delete"
              onClick={(e) => {
                e.stopPropagation(); onDelete(item.id);
              }}
              title="Delete conversation"
              aria-label="Delete conversation"
            >
              <IconTrash size={12} />
            </button>
          </div>
        ))
      )}
    </div>
  );
};

const AiChatSidebar = ({ collection, variant = 'sidebar' }) => {
  const dispatch = useDispatch();
  const isPopout = variant === 'popout';
  const [input, _setInput] = useState(() => draftInputCache);
  const setInput = useCallback((value) => {
    draftInputCache = value;
    _setInput(value);
  }, []);
  const [processingStage, setProcessingStage] = useState(null);
  const [availableModels, setAvailableModels] = useState([]);
  const [providersMap, setProvidersMap] = useState({});
  const [selectedModel, setSelectedModel] = useState(() => {
    try { return localStorage.getItem(SELECTED_MODEL_LS_KEY) ?? AUTO_MODEL_ID; } catch { return AUTO_MODEL_ID; }
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      const stored = parseInt(localStorage.getItem(SIDEBAR_WIDTH_LS_KEY), 10);
      if (!Number.isNaN(stored)) return clampSidebarWidth(stored);
    } catch {}
    return DEFAULT_SIDEBAR_WIDTH;
  });
  const [resizing, setResizing] = useState(false);
  const messagesEndRef = useRef(null);
  const messagesContainerRef = useRef(null);
  // Whether to follow the newest content: stops when the user scrolls up, resumes near the bottom.
  const isNearBottomRef = useRef(true);
  const lastUserScrollRef = useRef(0);
  const lastScrollTopRef = useRef(null);
  const pointerDownRef = useRef(false);
  const lastUserScrollDirectionRef = useRef(0);
  const textareaRef = useRef(null);
  const wasLoadingRef = useRef(false);
  const messageCountRef = useRef(0);
  const [isTyping, setIsTyping] = useState(false);

  const isOpen = useSelector((state) => state.chat.isOpen);
  const allChats = useSelector((state) => state.chat.chats);
  const tabs = useSelector((state) => state.tabs.tabs);
  const activeTabUid = useSelector((state) => state.tabs.activeTabUid);
  const preferences = useSelector((state) => state.app.preferences);
  const aiEnabled = get(preferences, 'ai.enabled', false);

  const focusedTab = find(tabs, (t) => t.uid === activeTabUid);

  const activeItem = useMemo(() => {
    if (!focusedTab || !collection) return null;
    const found = findItemInCollection(collection, activeTabUid);
    if (found) return found;
    return focusedTab.pathname ? findItemInCollectionByPathname(collection, focusedTab.pathname) : null;
  }, [focusedTab, collection, activeTabUid]);

  const aiContext = useMemo(() => {
    if (!focusedTab || !collection) return null;
    if (activeItem && (isItemARequest(activeItem) || activeItem.type === 'app')) {
      return { kind: 'request', item: activeItem, pathname: activeItem.pathname || '', name: activeItem.name || 'Untitled' };
    }
    if (activeItem && isItemAFolder(activeItem)) {
      return { kind: 'folder', folder: activeItem, pathname: activeItem.pathname || '', name: activeItem.name || 'Untitled' };
    }
    // Anything else (collection-settings, runner, variables, openapi-sync,
    // .js files in File Mode …) falls back to the collection root so the AI
    // button always opens a useful chat instead of a no-op.
    return { kind: 'collection', pathname: collection.pathname || '', name: collection.name || 'Untitled Collection' };
  }, [focusedTab, collection, activeItem]);

  const currentChat = allChats[activeTabUid] || { messages: [], isLoading: false, error: null, historyList: [] };
  const { messages, isLoading, error, historyList, conversationId } = currentChat;

  useEffect(() => {
    if (!isOpen || !aiEnabled) return;
    let cancelled = false;
    getAiStatus()
      .then((status) => {
        if (cancelled) return;
        setAvailableModels(status?.availableModels || []);
        setProvidersMap(status?.providers || {});
      })
      .catch(() => {
        if (cancelled) return;
        setAvailableModels([]);
        setProvidersMap({});
      });
    return () => { cancelled = true; };
  }, [isOpen, aiEnabled, preferences?.ai]);

  useEffect(() => {
    const { ipcRenderer } = window;
    if (!ipcRenderer) return;
    const unsub = ipcRenderer.on('main:ai-status-changed', (status) => {
      setAvailableModels(status?.availableModels || []);
      setProvidersMap(status?.providers || {});
    });
    return () => unsub();
  }, []);

  // Auto = empty string. We don't auto-correct to the first model — let the
  // backend pick, so users get smart defaults that adapt as providers change.
  useEffect(() => {
    if (selectedModel === AUTO_MODEL_ID) return;
    if (availableModels.length === 0) return;
    if (availableModels.some((m) => m.id === selectedModel)) return;
    setSelectedModel(AUTO_MODEL_ID);
    try { localStorage.setItem(SELECTED_MODEL_LS_KEY, AUTO_MODEL_ID); } catch {}
  }, [availableModels, selectedModel]);

  const requestName = aiContext?.name || activeItem?.name || 'Untitled';

  const appEnabled = useMemo(() => {
    if (aiContext?.kind !== 'request' || !activeItem) return true;
    if (activeItem.type === 'app') return true;
    return activeItem.draft
      ? get(activeItem, 'draft.app.enabled', false)
      : get(activeItem, 'app.enabled', false);
  }, [aiContext?.kind, activeItem]);

  const requestMethod = useMemo(() => {
    if (aiContext?.kind === 'folder') return 'FOLDER';
    if (aiContext?.kind === 'collection') return 'ROOT';
    if (!activeItem) return 'GET';
    if (activeItem.type === 'grpc-request') return 'GRPC';
    if (activeItem.type === 'ws-request') return 'WS';
    if (activeItem.type === 'graphql-request') return 'GQL';
    if (activeItem.type === 'app') return 'APP';
    if (appEnabled) return 'APP';
    return activeItem.draft
      ? get(activeItem, 'draft.request.method', 'GET')
      : get(activeItem, 'request.method', 'GET');
  }, [aiContext?.kind, activeItem, appEnabled]);

  // contentType drives the AI prompt, the diff target, and which entry of
  // allContent the backend treats as "active". For requests it follows the
  // request-pane tab. For folders / collections we read the settings sub-tab
  // (and the inner pre/post script split for the Script sub-tab).
  const requestPaneTab = focusedTab?.requestPaneTab;
  const scriptPaneTab = focusedTab?.scriptPaneTab;
  const contentType = useMemo(() => {
    if (aiContext?.kind === 'folder') {
      const sub = collection?.folderLevelSettingsSelectedTab?.[aiContext.folder.uid];
      if (sub === 'test') return 'tests';
      if (sub === 'docs') return 'docs';
      if (sub === 'script') return scriptPaneTab === 'post-response' ? 'post-response' : 'pre-request';
      return 'pre-request';
    }
    if (aiContext?.kind === 'collection') {
      const sub = collection?.settingsSelectedTab;
      if (sub === 'tests') return 'tests';
      if (sub === 'overview') return 'docs';
      if (sub === 'script') return scriptPaneTab === 'post-response' ? 'post-response' : 'pre-request';
      return 'pre-request';
    }
    switch (requestPaneTab) {
      case 'tests': return 'tests';
      case 'script': return scriptPaneTab === 'post-response' ? 'post-response' : 'pre-request';
      case 'docs': return 'docs';
      default: return 'app';
    }
  }, [aiContext, collection?.folderLevelSettingsSelectedTab, collection?.settingsSelectedTab, requestPaneTab, scriptPaneTab]);

  // Bind the chat to the active context's pathname so the history list
  // reflects this specific request/folder/collection and persistence keys stay
  // stable across sessions. Restoring the most recent conversation happens
  // once per tab — if the user explicitly starts a new chat, we don't
  // auto-replace it.
  const restoredOnceRef = useRef({});
  useEffect(() => {
    if (!isOpen || !aiContext || !collection) return;
    dispatch(setChatBinding({
      tabUid: activeTabUid,
      pathname: aiContext.pathname,
      collectionUid: collection.uid,
      contentType
    }));
    dispatch(refreshChatHistory(activeTabUid));
  }, [isOpen, aiContext?.pathname, collection?.uid, activeTabUid, contentType, dispatch]);

  // First-open restore: if this tab has no conversation yet and there's a
  // saved one for the same file, load the most recent.
  useEffect(() => {
    if (!isOpen || !activeTabUid) return;
    if (restoredOnceRef.current[activeTabUid]) return;
    if (currentChat.conversationId) return;
    if (currentChat.messages?.length > 0) return;
    if (!historyList || historyList.length === 0) return;
    restoredOnceRef.current[activeTabUid] = true;
    dispatch(openConversation(activeTabUid, historyList[0].id));
  }, [isOpen, activeTabUid, currentChat.conversationId, currentChat.messages?.length, historyList, dispatch]);

  const allContent = useMemo(() => {
    if (!aiContext) return {};
    if (aiContext.kind === 'request') {
      const item = aiContext.item;
      const draft = item.draft;
      const draftAppCode = get(item, 'draft.app.code');
      return {
        'app': draftAppCode != null ? draftAppCode : get(item, 'app.code', ''),
        'tests': draft ? get(draft, 'request.tests', '') : get(item, 'request.tests', ''),
        'pre-request': draft ? get(draft, 'request.script.req', '') : get(item, 'request.script.req', ''),
        'post-response': draft ? get(draft, 'request.script.res', '') : get(item, 'request.script.res', ''),
        'docs': draft ? get(draft, 'request.docs', '') : get(item, 'request.docs', '')
      };
    }
    if (aiContext.kind === 'folder') {
      const folder = aiContext.folder;
      const root = folder.draft || folder.root || {};
      return {
        'tests': get(root, 'request.tests', ''),
        'pre-request': get(root, 'request.script.req', ''),
        'post-response': get(root, 'request.script.res', ''),
        'docs': get(root, 'docs', '')
      };
    }
    // collection
    const root = collection?.draft?.root || collection?.root || {};
    return {
      'tests': get(root, 'request.tests', ''),
      'pre-request': get(root, 'request.script.req', ''),
      'post-response': get(root, 'request.script.res', ''),
      'docs': get(root, 'docs', '')
    };
  }, [aiContext, collection?.draft?.root, collection?.root]);

  const currentContent = allContent[contentType] || '';

  // requestContext (URL/method/headers/response shape) only makes sense for
  // HTTP-style request items. Folder, collection, and App chats skip it —
  // App items live under kind: 'request' but have no URL/method to surface.
  const requestContext = useMemo(() => {
    if (aiContext?.kind !== 'request' || !isItemARequest(aiContext.item)) return null;
    const item = aiContext.item;
    const draft = item.draft;
    return {
      url: draft ? get(item, 'draft.request.url', '') : get(item, 'request.url', ''),
      method: draft ? get(item, 'draft.request.method', '') : get(item, 'request.method', ''),
      headers: draft ? get(item, 'draft.request.headers', []) : get(item, 'request.headers', []),
      params: draft ? get(item, 'draft.request.params', []) : get(item, 'request.params', []),
      body: draft ? get(item, 'draft.request.body', null) : get(item, 'request.body', null),
      docs: draft ? get(item, 'draft.request.docs', null) : get(item, 'request.docs', null),
      responseStatus: get(item, 'response.status', null),
      responseData: get(item, 'response.data', null)
    };
  }, [aiContext]);

  // Variables payload is collection-scoped — works for request, folder, and
  // collection chats alike. Each entry is { name, value, scope, secret }; the
  // model gets a name-only preview in the prompt and can call search_variables
  // to fetch values (secrets come back redacted).
  const aiVariables = useMemo(() => {
    if (aiContext?.kind === 'request') return buildAiVariablesPayload(collection, aiContext.item);
    if (aiContext?.kind === 'folder') return buildAiVariablesPayload(collection, aiContext.folder);
    return buildAiVariablesPayload(collection, null);
  }, [collection, aiContext]);

  const aiRequests = useMemo(() => buildAiRequestsPayload(collection), [collection]);

  const chatsWithMessages = useMemo(() => {
    if (!collection) return [];
    return Object.entries(allChats)
      .filter(([, chat]) => chat.messages?.length > 0)
      .map(([tabUid, chat]) => {
        if (tabUid === collection.uid) {
          return { id: tabUid, name: collection.name || 'Untitled Collection', method: 'ROOT', messageCount: chat.messages.length };
        }
        const item = findItemInCollection(collection, tabUid);
        if (!item) return null;
        if (isItemAFolder(item)) {
          return { id: tabUid, name: item.name || 'Untitled', method: 'FOLDER', messageCount: chat.messages.length };
        }
        const method = item.draft
          ? get(item, 'draft.request.method', 'GET')
          : get(item, 'request.method', 'GET');
        return {
          id: tabUid,
          name: item.name || 'Untitled',
          method,
          messageCount: chat.messages.length
        };
      })
      .filter(Boolean);
  }, [allChats, collection]);

  const scrollToBottom = useCallback((behavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  }, []);

  // Only the user's own scrolling changes "follow"; position changes caused by content resizing do not.
  const handleMessagesScroll = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;

    const previousScrollTop = lastScrollTopRef.current;
    const currentScrollTop = el.scrollTop;
    const movedUp = previousScrollTop != null && currentScrollTop < previousScrollTop;
    const movedDown = previousScrollTop != null && currentScrollTop > previousScrollTop;
    lastScrollTopRef.current = currentScrollTop;

    const isUserScrolling = pointerDownRef.current || Date.now() - lastUserScrollRef.current <= 300;
    if (!isUserScrolling) return;

    if (movedUp) {
      lastUserScrollDirectionRef.current = -1;
      isNearBottomRef.current = false;
      return;
    }

    const atBottom = el.scrollHeight - currentScrollTop - el.clientHeight < 24;
    if (!atBottom) return;

    // Content growth / the typewriter glide can scroll down inside the 300ms
    // user-input window. Only resume following when the user is actively
    // dragging or the last user input was downward. Touch has no deltaY, so
    // its direction comes from the scrollTop delta above (movedDown); glide
    // and content growth cannot reach here while following is disabled.
    if (pointerDownRef.current || lastUserScrollDirectionRef.current > 0 || (movedDown && lastUserScrollDirectionRef.current >= 0)) {
      isNearBottomRef.current = true;
    }
  }, []);

  const handleMessagesKeyDown = useCallback((e) => {
    const el = messagesContainerRef.current;
    if (!el) return;
    if (e.target !== el) return;

    const { key } = e;
    let direction = 0;
    if (key === 'PageUp' || key === 'ArrowUp') direction = -1;
    else if (key === 'PageDown' || key === 'ArrowDown') direction = 1;
    else if (key === 'Home') direction = -1;
    else if (key === 'End') direction = 1;
    else if (key === ' ' || key === 'Spacebar') direction = e.shiftKey ? -1 : 1;
    else return;

    lastUserScrollRef.current = Date.now();
    lastUserScrollDirectionRef.current = direction;
    if (direction < 0) isNearBottomRef.current = false;
  }, []);

  const handleMessagesUserScroll = useCallback((e) => {
    lastUserScrollRef.current = Date.now();
    const el = messagesContainerRef.current;
    if (el) lastScrollTopRef.current = el.scrollTop;

    if (typeof e.deltaY === 'number') {
      lastUserScrollDirectionRef.current = e.deltaY < 0 ? -1 : e.deltaY > 0 ? 1 : 0;
      if (e.deltaY < 0) isNearBottomRef.current = false;
      return;
    }

    // Touch direction is resolved from scrollTop changes in handleMessagesScroll.
    lastUserScrollDirectionRef.current = 0;
  }, []);

  useEffect(() => {
    // Resolve the owning document once after mount. The container ref is set by
    // this point, and moving the chat into another document (popout) requires a
    // remount, which re-runs this effect and re-resolves. Fall back to the
    // module `document` if the ref is empty.
    const doc = messagesContainerRef.current?.ownerDocument || document;
    const handlePointerRelease = () => {
      pointerDownRef.current = false;
    };
    doc.addEventListener('pointerup', handlePointerRelease);
    doc.addEventListener('pointercancel', handlePointerRelease);
    return () => {
      doc.removeEventListener('pointerup', handlePointerRelease);
      doc.removeEventListener('pointercancel', handlePointerRelease);
    };
  }, []);

  useEffect(() => {
    if (!isNearBottomRef.current) return;
    const streaming = isTyping || messages.some((m) => m.isStreaming);
    const countChanged = messages.length !== messageCountRef.current;
    messageCountRef.current = messages.length;
    // While typing, Typewriter glides the scroll position every frame, so don't scroll on each chunk here.
    if (streaming && !countChanged) return;
    scrollToBottom(streaming ? 'auto' : 'smooth');
  }, [messages, isTyping, scrollToBottom]);

  useEffect(() => {
    if (isOpen) textareaRef.current?.focus();
  }, [isOpen]);

  // Return focus to the prompt input when an AI response completes so
  // the user can immediately type a follow-up without clicking back in.
  useEffect(() => {
    if (wasLoadingRef.current && !isLoading && isOpen) {
      textareaRef.current?.focus();
    }
    wasLoadingRef.current = isLoading;
  }, [isLoading, isOpen]);

  // Re-measure the textarea on mount when a draft was restored from the
  // module cache (pop-out/dock remount) so it isn't stuck at one row.
  useEffect(() => {
    const el = textareaRef.current;
    if (el && el.value) {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 150) + 'px';
    }
  }, []);

  useEffect(() => {
    if (!resizing) return;
    const handleMouseMove = (e) => {
      e.preventDefault();
      setSidebarWidth(clampSidebarWidth(window.innerWidth - e.clientX));
    };
    const handleMouseUp = (e) => {
      e.preventDefault();
      setResizing(false);
      dispatch(updateIsDragging({ isDragging: false }));
      setSidebarWidth((width) => {
        try { localStorage.setItem(SIDEBAR_WIDTH_LS_KEY, String(width)); } catch {}
        return width;
      });
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [resizing, dispatch]);

  const handleResizeStart = (e) => {
    e.preventDefault();
    setResizing(true);
    dispatch(updateIsDragging({ isDragging: true }));
  };

  useEffect(() => {
    if (!isLoading) {
      setProcessingStage(null);
      return;
    }
    const last = messages[messages.length - 1];
    if (last?.isStreaming && last.content) setProcessingStage('generating');
    else if (last?.isStreaming) setProcessingStage('thinking');
    else setProcessingStage('sending');
  }, [isLoading, messages]);

  const handleTextareaChange = (e) => {
    setInput(e.target.value);
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 150) + 'px';
    }
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (!input.trim() || isLoading || availableModels.length === 0) return;

    flushTypewriters();
    isNearBottomRef.current = true;
    const text = input.trim();
    setInput('');
    setProcessingStage('sending');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    try {
      const modelFormat = selectedModelEntry?.apiFormat || null;
      await dispatch(sendAiMessage(activeTabUid, text, allContent, requestContext, selectedModel, modelFormat, contentType, aiVariables, appEnabled, aiRequests));
      setProcessingStage('applying');
      setTimeout(() => setProcessingStage(null), 500);
    } catch (err) {
      console.error('Failed to send AI message:', err);
      setProcessingStage(null);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleStop = () => {
    flushTypewriters();
    if (isLoading) dispatch(stopAiStream(activeTabUid));
    setProcessingStage(null);
  };

  const handleApplyCode = (code, originalCode, messageIndex, msgContentType, writeIndex) => {
    if (!aiContext || code == null) return;
    const targetType = msgContentType || contentType;

    // Bail if the live buffer has drifted from what the AI based the diff on.
    // The DiffView already disables the button in this case, but guarding here
    // too means the keyboard / programmatic path can't blow away local edits.
    const liveContent = allContent[targetType] || '';
    if (originalCode != null && liveContent !== originalCode) {
      return;
    }

    if (aiContext.kind === 'request') {
      const payload = { itemUid: aiContext.item.uid, collectionUid: collection.uid };
      switch (targetType) {
        case 'tests': dispatch(updateRequestTests({ ...payload, tests: code })); break;
        case 'pre-request': dispatch(updateRequestScript({ ...payload, script: code })); break;
        case 'post-response': dispatch(updateResponseScript({ ...payload, script: code })); break;
        case 'docs': dispatch(updateRequestDocs({ ...payload, docs: code })); break;
        default: dispatch(updateAppCode({ ...payload, code })); break;
      }
    } else if (aiContext.kind === 'folder') {
      const payload = { folderUid: aiContext.folder.uid, collectionUid: collection.uid };
      switch (targetType) {
        case 'tests': dispatch(updateFolderTests({ ...payload, tests: code })); break;
        case 'pre-request': dispatch(updateFolderRequestScript({ ...payload, script: code })); break;
        case 'post-response': dispatch(updateFolderResponseScript({ ...payload, script: code })); break;
        case 'docs': dispatch(updateFolderDocs({ ...payload, docs: code })); break;
        // Folders / collections have no 'app' equivalent. Bail rather than
        // marking the diff accepted when nothing was dispatched.
        default: return;
      }
    } else {
      const payload = { collectionUid: collection.uid };
      switch (targetType) {
        case 'tests': dispatch(updateCollectionTests({ ...payload, tests: code })); break;
        case 'pre-request': dispatch(updateCollectionRequestScript({ ...payload, script: code })); break;
        case 'post-response': dispatch(updateCollectionResponseScript({ ...payload, script: code })); break;
        case 'docs': dispatch(updateCollectionDocs({ ...payload, docs: code })); break;
        default: return;
      }
    }

    dispatch(setMessageCodeStatus({
      tabUid: activeTabUid,
      messageIndex,
      status: 'accepted',
      writeIndex
    }));
  };

  const handleRejectCode = (messageIndex, writeIndex) => {
    dispatch(setMessageCodeStatus({
      tabUid: activeTabUid,
      messageIndex,
      status: 'rejected',
      writeIndex
    }));
  };

  const handleNewChat = () => {
    setHistoryOpen(false);
    restoredOnceRef.current[activeTabUid] = true; // suppress restore
    dispatch(startNewConversation({ tabUid: activeTabUid, contentType }));
    textareaRef.current?.focus();
  };

  const handlePickConversation = (id) => {
    setHistoryOpen(false);
    restoredOnceRef.current[activeTabUid] = true;
    dispatch(openConversation(activeTabUid, id));
  };

  const handleDeleteConversation = (id) => {
    dispatch(removeConversation(activeTabUid, id));
  };

  const handleClose = () => dispatch(closeAiSidebar());
  const handleTogglePopout = () => dispatch(isPopout ? showAiSidebar() : popOutAiChat());
  const handleSwitchChat = (tabUid) => dispatch(focusTab({ uid: tabUid }));

  const handleSuggestionClick = (suggestion) => {
    setInput(suggestion);
    textareaRef.current?.focus();
  };

  const handleModelSelect = (modelId) => {
    setSelectedModel(modelId);
    try { localStorage.setItem(SELECTED_MODEL_LS_KEY, modelId); } catch {}
  };

  const selectedModelEntry = useMemo(() => {
    if (selectedModel === AUTO_MODEL_ID) return null;
    return availableModels.find((m) => m.id === selectedModel) || null;
  }, [availableModels, selectedModel]);

  const selectedModelLabel = useMemo(() => {
    if (!selectedModelEntry) return 'Auto';
    const suffix = selectedModelEntry.apiFormat === 'responses' ? ' · Responses API' : '';
    return `${selectedModelEntry.label}${suffix}`;
  }, [selectedModelEntry]);

  const ModelSelectorTrigger = forwardRef((props, ref) => (
    <div ref={ref} className="model-btn" {...props}>
      <IconSparkles size={14} strokeWidth={1.75} />
      <span>{selectedModelLabel}</span>
      <IconChevronDown size={12} />
    </div>
  ));
  ModelSelectorTrigger.displayName = 'ModelSelectorTrigger';

  const modelMenuItems = useMemo(() => {
    const groups = new Map();
    for (const model of availableModels) {
      const providerId = model.provider;
      if (!groups.has(providerId)) {
        groups.set(providerId, { name: providersMap[providerId]?.label || providerId, options: [] });
      }
      const usage = formatCopilotMultiplier(model.multiplier);
      groups.get(providerId).options.push({
        id: model.id,
        label: [model.label, model.apiFormat === 'responses' ? 'Responses API' : null, usage].filter(Boolean).join(' · '),
        onClick: () => handleModelSelect(model.id)
      });
    }
    return [
      {
        name: 'Default',
        options: [{ id: AUTO_MODEL_ID, label: 'Auto', onClick: () => handleModelSelect(AUTO_MODEL_ID) }]
      },
      ...groups.values()
    ];
  }, [availableModels, providersMap]);

  const hasActiveStream = messages.some((m) => m.isStreaming);

  const renderProcessingIndicator = () => {
    if (!processingStage || processingStage === 'thinking' || hasActiveStream) return null;
    const stage = PROCESSING_STAGES.find((s) => s.id === processingStage) || PROCESSING_STAGES[0];
    return (
      <div className="processing-indicator">
        <div className="processing-content">
          <div className="processing-icon">
            {stage.icon === 'sparkles' && <IconSparkles size={12} />}
            {stage.icon === 'wand' && <IconWand size={12} />}
            {stage.icon === 'code' && <IconCode size={12} />}
            {stage.icon === 'send' && <IconCornerDownLeft size={12} />}
          </div>
          <span className="processing-label">{stage.label}</span>
          <div className="processing-dots"><span></span><span></span><span></span></div>
        </div>
        <div className="processing-bar"><div className="processing-bar-fill"></div></div>
      </div>
    );
  };

  const renderMessage = (msg, index) => {
    const isUser = msg.role === 'user';
    const isStreaming = msg.isStreaming;
    const activities = msg.toolActivity || [];
    const hasPendingTool = activities.some((a) => !a.done);
    const content = msg.content || '';

    const showWorking = isStreaming && activities.length > 0 && !hasPendingTool;
    const fullTimeline = buildMessageTimeline(content, activities);

    return (
      <div key={`${activeTabUid}:${conversationId ?? 'new'}:${index}`} className={`message ${msg.role} ${isStreaming ? 'streaming' : ''}`}>
        <div className="message-content">
          {isUser ? content : (
            <TypewriterMessage
              id={`${activeTabUid}:${conversationId ?? 'new'}:${index}`}
              content={content}
              isStreaming={isStreaming}
              scrollRef={messagesContainerRef}
              followRef={isNearBottomRef}
              onTypingChange={setIsTyping}
            >
              {(shown, typing) => {
                const timeline = typing ? paceTimeline(fullTimeline, shown.length) : fullTimeline;
                const showThinking = (isStreaming || typing) && !shown && activities.length === 0;
                return (
                  <>
                    {showThinking && (
                      <div className="message-status">
                        <span className="message-status__spinner" />
                        <span>Thinking…</span>
                      </div>
                    )}

                    {timeline.map((part, partIndex) => {
                      if (part.type === 'tools') {
                        return <ToolActivityGroup key={`tools-${partIndex}`} activities={part.activities} />;
                      }
                      const segments = parseMessageSegments(part.content);
                      const isLastTextPart = !timeline.slice(partIndex + 1).some((p) => p.type === 'text');
                      return (
                        <React.Fragment key={`text-${partIndex}`}>
                          {segments.map((segment, segIndex) => {
                            const isLastSegment = isLastTextPart && segIndex === segments.length - 1;
                            if (segment.type === 'code') {
                              return (
                                <AssistantCodeBlock
                                  key={`p${partIndex}-s${segIndex}`}
                                  content={segment.content}
                                  language={segment.language}
                                  isOpen={segment.isOpen}
                                  isStreaming={isStreaming || typing}
                                  isLast={isLastSegment}
                                />
                              );
                            }
                            if (typing) {
                              return <StreamingText key={`p${partIndex}-s${segIndex}`} text={segment.content} showCaret={isLastSegment} />;
                            }
                            return (
                              <div key={`p${partIndex}-s${segIndex}`} className="prose markdown-body">
                                <MarkdownHtml html={renderMarkdown(segment.content)} />
                                {isStreaming && isLastSegment && <span className="cursor">|</span>}
                              </div>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}

                    {showWorking && (
                      <div className="message-status">
                        <span className="message-status__spinner" />
                        <span>Working…</span>
                      </div>
                    )}

                    {!isStreaming && !typing && msg.writes?.length > 0 && msg.writes.map((write, writeIdx) => {
                      if (write.content === write.originalContent) return null;
                      const liveContent = allContent[write.type] || '';
                      const isStale = liveContent !== write.originalContent;
                      const notRead = !write.wasRead;
                      return (
                        <DiffView
                          key={`write-${writeIdx}`}
                          originalCode={write.originalContent || ''}
                          newCode={write.content}
                          contentTypeLabel={CONTENT_TYPE_LABELS[write.type] || write.type}
                          warning={
                            notRead ? 'Content was not read first — changes may overwrite unrelated edits'
                              : isStale ? 'Content has been modified since AI read it'
                                : null
                          }
                          disableAccept={isStale || notRead}
                          onAccept={() => handleApplyCode(write.content, write.originalContent, index, write.type, writeIdx)}
                          onReject={() => handleRejectCode(index, writeIdx)}
                          status={write.status}
                        />
                      );
                    })}

                    {!isStreaming && !typing && !msg.writes && msg.code && msg.originalCode && msg.code !== msg.originalCode && (
                      <DiffView
                        originalCode={msg.originalCode || ''}
                        newCode={msg.code}
                        onAccept={() => handleApplyCode(msg.code, msg.originalCode, index, msg.contentType)}
                        onReject={() => handleRejectCode(index)}
                        status={msg.codeStatus}
                      />
                    )}

                    {!isStreaming && !typing && msg.cancelled && (
                      <div className="message-cancelled"><em>Cancelled</em></div>
                    )}
                  </>
                );
              }}
            </TypewriterMessage>
          )}
        </div>
      </div>
    );
  };

  const renderEmptyState = () => {
    const suggestions = SUGGESTIONS_BY_TYPE[contentType] || SUGGESTIONS_BY_TYPE.app;
    return (
      <div className="empty-state">
        <div className="empty-icon"><IconSparkles size={20} /></div>
        <h3>AI Assistant</h3>
        <p>Ask me to generate or modify code, tests, scripts, and docs.</p>
        <div className="suggestions">
          <p className="suggestions-title">Try asking:</p>
          <div className="suggestion-chips">
            {suggestions.map((s, i) => (
              <button key={i} className="suggestion-chip" onClick={() => handleSuggestionClick(s.prompt)}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  };

  if (!isOpen) return null;
  if (!aiContext) return null;

  const placeholders = PLACEHOLDER_BY_TYPE[contentType] || PLACEHOLDER_BY_TYPE.app;
  const placeholder = currentContent ? placeholders.filled : placeholders.empty;
  const historyCount = historyList?.length || 0;

  return (
    <StyledWrapper
      className={isPopout ? 'popout' : ''}
      style={isPopout ? undefined : { width: sidebarWidth }}
    >
      {!isPopout && (
        <div
          className="ai-sidebar-resize-handle"
          data-testid="ai-sidebar-resize-handle"
          onMouseDown={handleResizeStart}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize AI sidebar"
        >
          <div className="drag-border" />
        </div>
      )}
      <div className="ai-sidebar">
        <div className="ai-sidebar-header">
          <span className="header-title">AI Assistant</span>
          <button className="icon-btn close-btn" onClick={handleClose} title="Close">
            <IconX size={14} />
          </button>
        </div>

        <div className="ai-sidebar-toolbar">
          <div className="toolbar-left">
            <span className={`header-method method-${(requestMethod || 'get').toLowerCase()}`}>{requestMethod}</span>
            <span className="header-request-name">{requestName}</span>
            {chatsWithMessages.length > 1 && (
              <MenuDropdown
                items={chatsWithMessages.map((chat) => ({
                  id: chat.id,
                  label: `${chat.method} · ${chat.name}`,
                  onClick: () => handleSwitchChat(chat.id)
                }))}
                placement="bottom-start"
                selectedItemId={activeTabUid}
              >
                <button className="chat-switcher-btn" title="Switch chat">
                  <IconChevronDown size={14} />
                </button>
              </MenuDropdown>
            )}
          </div>
          <div className="toolbar-actions">
            <button
              className="icon-btn"
              onClick={handleNewChat}
              title="New Session"
              disabled={isLoading || messages.length === 0}
            >
              <IconPlus size={14} />
            </button>
            <div className="history-wrap">
              <button
                className={`icon-btn ${historyOpen ? 'is-active' : ''}`}
                onClick={() => setHistoryOpen((v) => !v)}
                title="History"
                disabled={historyCount === 0}
              >
                <IconHistory size={14} />
              </button>
              {historyOpen && (
                <HistoryPopover
                  items={historyList || []}
                  activeId={conversationId}
                  onPick={handlePickConversation}
                  onDelete={handleDeleteConversation}
                  onClose={() => setHistoryOpen(false)}
                />
              )}
            </div>
            <button
              className="icon-btn"
              onClick={handleTogglePopout}
              title={isPopout ? 'Dock to sidebar' : 'Open in new window'}
              data-testid="ai-popout-toggle"
            >
              {isPopout ? <IconLayoutSidebarRightExpand size={14} /> : <IconExternalLink size={14} />}
            </button>
          </div>
        </div>

        <div
          className="ai-sidebar-messages"
          ref={messagesContainerRef}
          tabIndex={0}
          onScroll={handleMessagesScroll}
          onWheel={handleMessagesUserScroll}
          onTouchMove={handleMessagesUserScroll}
          onKeyDown={handleMessagesKeyDown}
          onPointerDown={() => {
            pointerDownRef.current = true;
            const el = messagesContainerRef.current;
            if (el) lastScrollTopRef.current = el.scrollTop;
          }}
        >
          {messages.length === 0 ? renderEmptyState() : (
            <>
              {messages.map(renderMessage)}
              {renderProcessingIndicator()}
            </>
          )}
          {error && (
            <div className="error-message">
              <div className="error-icon">!</div>
              <div className="error-text">{error}</div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="ai-sidebar-input">
          {availableModels.length === 0 ? (
            <div className="no-models-warning">
              No AI models available. Configure a provider and enable models in Preferences &gt; AI.
            </div>
          ) : (
            <div className="input-container">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={handleTextareaChange}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                disabled={isLoading}
                rows={1}
              />
              <div className="input-actions">
                <div className="model-selector">
                  <MenuDropdown
                    items={modelMenuItems}
                    placement="top-start"
                    selectedItemId={selectedModel}
                    showGroupDividers={false}
                    groupStyle="select"
                  >
                    <ModelSelectorTrigger />
                  </MenuDropdown>
                </div>
                {isLoading || isTyping ? (
                  <Button
                    variant="filled"
                    color="danger"
                    size="xs"
                    rounded="sm"
                    icon={<IconPlayerStop size={12} />}
                    onClick={handleStop}
                    title="Stop generating"
                  >
                    Stop
                  </Button>
                ) : (
                  <button
                    className="send-btn"
                    onClick={handleSubmit}
                    title="Send (Enter)"
                    disabled={!input.trim()}
                  >
                    Send <IconCornerDownLeft size={12} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </StyledWrapper>
  );
};

export default AiChatSidebar;
