// ChatGPT Smart Index Content Script
class ChatGPTSmartIndex {
  constructor() {
    this.sidebar = null;
    this.floatingTab = null;
    this.prompts = [];
    this.pinnedPrompts = new Set();
    this.isHidden = false;
    this.sidebarWidth = 320;
    this.observer = null;
    this.searchTerm = '';
    
    // Load state from storage
    this.loadState().then(() => {
      this.init();
    });
  }

  async loadState() {
    try {
      const result = await chrome.storage.local.get([
        'pinnedPrompts',
        'isHidden',
        'sidebarWidth'
      ]);
      
      this.pinnedPrompts = new Set(result.pinnedPrompts || []);
      this.isHidden = result.isHidden || false;
      this.sidebarWidth = result.sidebarWidth || 320;
    } catch (error) {
      console.log('Error loading state:', error);
    }
  }

  async saveState() {
    try {
      await chrome.storage.local.set({
        pinnedPrompts: Array.from(this.pinnedPrompts),
        isHidden: this.isHidden,
        sidebarWidth: this.sidebarWidth
      });
    } catch (error) {
      console.log('Error saving state:', error);
    }
  }

  init() {
    this.createSidebar();
    this.createFloatingTab();
    this.setupObserver();
    this.setupMessageListener();
    this.updatePromptList();
    
    // Set initial state
    if (this.isHidden) {
      this.hideSidebar();
    }
  }

  createSidebar() {
    this.sidebar = document.createElement('div');
    this.sidebar.id = 'chatgpt-smart-index';
    this.sidebar.className = 'chatgpt-index-sidebar';
    this.sidebar.style.width = `${this.sidebarWidth}px`;
    
    this.sidebar.innerHTML = `
      <div class="sidebar-header">
        <h3>ChatGPT Smart Index</h3>
        <div class="header-controls">
          <button class="close-btn" title="Close sidebar">✕</button>
        </div>
      </div>
      <div class="sidebar-content">
        <div class="search-container">
          <input type="text" placeholder="Search prompts..." class="search-input">
        </div>
        <div class="prompt-list"></div>
      </div>
      <div class="resize-handle"></div>
    `;

    document.body.appendChild(this.sidebar);
    this.setupSidebarEvents();
  }

  createFloatingTab() {
    this.floatingTab = document.createElement('div');
    this.floatingTab.id = 'chatgpt-index-tab';
    this.floatingTab.className = 'chatgpt-index-tab hidden';
    this.floatingTab.innerHTML = '◀ Index';
    this.floatingTab.title = 'Open Smart Index (Alt+I)';
    
    document.body.appendChild(this.floatingTab);
    
    this.floatingTab.addEventListener('click', () => {
      this.showSidebar();
    });
  }

  setupSidebarEvents() {
    // Close button
    const closeBtn = this.sidebar.querySelector('.close-btn');
    closeBtn.addEventListener('click', () => {
      this.hideSidebar();
    });

    // Search input
    const searchInput = this.sidebar.querySelector('.search-input');
    searchInput.addEventListener('input', (e) => {
      this.searchTerm = e.target.value.toLowerCase();
      this.filterPrompts();
    });

    // Resize handle
    const resizeHandle = this.sidebar.querySelector('.resize-handle');
    this.setupResizing(resizeHandle);
  }

  setupResizing(handle) {
    let isResizing = false;
    let startX = 0;
    let startWidth = 0;

    handle.addEventListener('mousedown', (e) => {
      isResizing = true;
      startX = e.clientX;
      startWidth = parseInt(document.defaultView.getComputedStyle(this.sidebar).width, 10);
      document.addEventListener('mousemove', resize);
      document.addEventListener('mouseup', stopResize);
      document.body.style.userSelect = 'none';
    });

    const resize = (e) => {
      if (!isResizing) return;
      const width = startWidth - (e.clientX - startX);
      if (width >= 250 && width <= 600) {
        this.sidebar.style.width = width + 'px';
        this.sidebarWidth = width;
      }
    };

    const stopResize = () => {
      isResizing = false;
      document.removeEventListener('mousemove', resize);
      document.removeEventListener('mouseup', stopResize);
      document.body.style.userSelect = '';
      this.saveState();
    };
  }

  setupObserver() {
    const targetNode = document.querySelector('main') || document.body;
    
    this.observer = new MutationObserver((mutations) => {
      let shouldUpdate = false;
      
      mutations.forEach((mutation) => {
        if (mutation.type === 'childList') {
          // Check if new messages were added or DOM structure changed
          shouldUpdate = true;
        }
      });
      
      if (shouldUpdate) {
        // Debounce the update
        clearTimeout(this.updateTimeout);
        this.updateTimeout = setTimeout(() => {
          this.updatePromptList();
        }, 500);
      }
    });

    this.observer.observe(targetNode, {
      childList: true,
      subtree: true,
      attributes: false
    });
  }

  setupMessageListener() {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      console.log('ChatGPT Smart Index: Received message', request);
      if (request.action === "toggle-sidebar") {
        console.log('ChatGPT Smart Index: Toggling sidebar');
        this.toggleSidebar();
        sendResponse({ status: "toggled" });
        return true;
      }
    });

    // Also add a fallback keyboard listener directly in content script
    document.addEventListener('keydown', (e) => {
      if (e.altKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        console.log('ChatGPT Smart Index: Direct keyboard shortcut triggered');
        this.toggleSidebar();
      }
    });
  }

  extractPrompts() {
    const prompts = [];
    
    // Try different selectors for user messages
    const selectors = [
      '[data-message-author-role="user"]',
      '.text-base:has(.whitespace-pre-wrap)',
      'div[class*="user"] .whitespace-pre-wrap',
      '.prose .whitespace-pre-wrap'
    ];
    
    let userMessages = [];
    
    for (const selector of selectors) {
      userMessages = document.querySelectorAll(selector);
      if (userMessages.length > 0) break;
    }
    
    // Fallback: look for patterns in the conversation
    if (userMessages.length === 0) {
      const allMessages = document.querySelectorAll('.text-base, .prose');
      userMessages = Array.from(allMessages).filter(msg => {
        const parent = msg.closest('[class*="user"], [data-message-author-role="user"]');
        return parent || this.looksLikeUserMessage(msg);
      });
    }

    userMessages.forEach((element, index) => {
      const textContent = this.extractTextContent(element);
      if (textContent && textContent.length > 10) {
        prompts.push({
          id: `prompt-${index}`,
          text: textContent,
          element: element,
          isPinned: this.pinnedPrompts.has(`prompt-${index}`)
        });
      }
    });

    return prompts;
  }

  looksLikeUserMessage(element) {
    const text = element.textContent.trim();
    const hasQuestion = text.includes('?');
    const hasCommand = text.match(/^(create|make|write|explain|tell|show|help|can you|please|how)/i);
    const isShort = text.length < 1000;
    const parent = element.parentElement;
    const hasUserIndicator = parent && parent.textContent.toLowerCase().includes('you');
    
    return (hasQuestion || hasCommand) && isShort && !hasUserIndicator;
  }

  extractTextContent(element) {
    // Get clean text content without extra whitespace
    let text = element.textContent || element.innerText || '';
    text = text.replace(/\s+/g, ' ').trim();
    
    // Limit length for display
    if (text.length > 200) {
      text = text.substring(0, 197) + '...';
    }
    
    return text;
  }

  updatePromptList() {
    this.prompts = this.extractPrompts();
    this.renderPrompts();
  }

  renderPrompts() {
    const promptList = this.sidebar.querySelector('.prompt-list');
    if (!promptList) return;

    const filteredPrompts = this.prompts.filter(prompt => {
      if (this.searchTerm) {
        return prompt.text.toLowerCase().includes(this.searchTerm);
      }
      return true;
    });

    // Sort prompts: pinned first, then by order
    filteredPrompts.sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return 0;
    });

    promptList.innerHTML = '';
    
    if (filteredPrompts.length === 0) {
      promptList.innerHTML = '<div class="no-prompts">No prompts found</div>';
      return;
    }

    filteredPrompts.forEach((prompt, index) => {
      const promptItem = document.createElement('div');
      promptItem.className = `prompt-item ${prompt.isPinned ? 'pinned' : ''}`;
      
      promptItem.innerHTML = `
        <div class="prompt-text">${prompt.text}</div>
        <button class="pin-btn" title="${prompt.isPinned ? 'Unpin' : 'Pin'} prompt">
          ${prompt.isPinned ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"/></svg>' : '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" opacity="0.5"><path d="M14 4v3.5l1 1.5v3h-1.8v6h-2.4v-6H9v-3l1-1.5V4h4m2-2H8v2H7v5.5L5 12v4h6.2v6h1.6v-6H19v-4l-2-2.5V2h-1z"/></svg>'}
        </button>
      `;
      
      // Click to scroll to prompt
      promptItem.addEventListener('click', (e) => {
        if (e.target.classList.contains('pin-btn')) return;
        this.scrollToPrompt(prompt);
      });
      
      // Pin/unpin functionality
      const pinBtn = promptItem.querySelector('.pin-btn');
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.togglePin(prompt);
      });
      
      promptList.appendChild(promptItem);
    });
  }

  filterPrompts() {
    this.renderPrompts();
  }

  scrollToPrompt(prompt) {
    if (prompt.element) {
      prompt.element.scrollIntoView({ 
        behavior: 'smooth', 
        block: 'center' 
      });
      
      // Highlight the prompt temporarily
      prompt.element.style.background = 'rgba(59, 130, 246, 0.1)';
      prompt.element.style.borderRadius = '8px';
      prompt.element.style.transition = 'background 0.3s ease';
      
      setTimeout(() => {
        prompt.element.style.background = '';
      }, 2000);
    }
  }

  togglePin(prompt) {
    if (prompt.isPinned) {
      this.pinnedPrompts.delete(prompt.id);
      prompt.isPinned = false;
    } else {
      this.pinnedPrompts.add(prompt.id);
      prompt.isPinned = true;
    }
    
    this.saveState();
    this.renderPrompts();
  }

  toggleSidebar() {
    if (this.isHidden) {
      this.showSidebar();
    } else {
      this.hideSidebar();
    }
  }

  showSidebar() {
    this.isHidden = false;
    this.sidebar.classList.remove('hidden');
    this.floatingTab.classList.add('hidden');
    this.saveState();
  }

  hideSidebar() {
    this.isHidden = true;
    this.sidebar.classList.add('hidden');
    this.floatingTab.classList.remove('hidden');
    this.saveState();
  }
}

// Initialize the extension
let smartIndex = null;

// Wait for the page to be ready
function initializeExtension() {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      setTimeout(() => {
        smartIndex = new ChatGPTSmartIndex();
      }, 1000);
    });
  } else {
    setTimeout(() => {
      smartIndex = new ChatGPTSmartIndex();
    }, 1000);
  }
}

// Check if we're on the right domain
if (window.location.hostname.includes('openai.com') || window.location.hostname.includes('chatgpt.com')) {
  initializeExtension();
}

// Handle navigation changes (SPA)
let lastUrl = location.href;
new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    if (smartIndex) {
      setTimeout(() => {
        smartIndex.updatePromptList();
      }, 2000);
    }
  }
}).observe(document, { subtree: true, childList: true });