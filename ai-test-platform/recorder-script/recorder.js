/**
 * AI Test Platform — Browser Session Recorder
 * Inject this script into any web page to record user interactions.
 * Usage: AITestRecorder.start({ sessionId, apiUrl })
 */
(function (global) {
  'use strict';

  const AITestRecorder = {
    sessionId: null,
    apiUrl: null,
    isRecording: false,
    actionQueue: [],
    flushTimer: null,
    networkObserver: null,
    mutationObserver: null,
    scrollTimer: null,
    dragState: null,

    start({ sessionId, apiUrl }) {
      if (this.isRecording) return console.warn('[Recorder] Already recording');
      this.sessionId = sessionId;
      this.apiUrl = apiUrl;
      this.isRecording = true;
      this._attachListeners();
      this._interceptXHR();
      this._interceptFetch();
      this._observeDOMMutations();
      this._startFlushTimer();
      console.log('[Recorder] Recording started for session:', sessionId);
    },

    stop() {
      if (!this.isRecording) return;
      this.isRecording = false;
      this._detachListeners();
      if (this.mutationObserver) this.mutationObserver.disconnect();
      if (this.flushTimer) clearInterval(this.flushTimer);
      this._flushQueue(true);
      console.log('[Recorder] Recording stopped');
    },

    _attachListeners() {
      this._handlers = {
        click: this._onMouseClick.bind(this),
        input: this._onInput.bind(this),
        change: this._onChange.bind(this),
        keydown: this._onKeyDown.bind(this),
        submit: this._onSubmit.bind(this),
        scroll: this._onScroll.bind(this),
        dragstart: this._onDragStart.bind(this),
        dragend: this._onDragEnd.bind(this),
        drop: this._onDrop.bind(this),
        focus: this._onFocus.bind(this),
        hashchange: this._onHashChange.bind(this),
        popstate: this._onPopState.bind(this),
      };

      const opts = { capture: true, passive: true };
      Object.entries(this._handlers).forEach(([event, handler]) => {
        document.addEventListener(event, handler, opts);
      });

      window.addEventListener('hashchange', this._handlers.hashchange);
      window.addEventListener('popstate', this._handlers.popstate);
    },

    _detachListeners() {
      if (!this._handlers) return;
      const opts = { capture: true };
      Object.entries(this._handlers).forEach(([event, handler]) => {
        document.removeEventListener(event, handler, opts);
      });
      window.removeEventListener('hashchange', this._handlers.hashchange);
      window.removeEventListener('popstate', this._handlers.popstate);
    },

    _onMouseClick(e) {
      const target = e.target;
      if (!target || target === document.body || target === document.documentElement) return;
      this._recordAction('click', {
        elementData: this._extractElementData(target),
        coordinates: { x: Math.round(e.clientX), y: Math.round(e.clientY) },
        inputValue: null,
      });
    },

    _onInput(e) {
      const target = e.target;
      if (!['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
      this._recordAction('input', {
        elementData: this._extractElementData(target),
        inputValue: target.value,
        coordinates: null,
      });
    },

    _onChange(e) {
      const target = e.target;
      const tagName = target.tagName;

      if (tagName === 'SELECT') {
        this._recordAction('select', {
          elementData: this._extractElementData(target),
          inputValue: target.value,
          coordinates: null,
        });
      } else if (target.type === 'checkbox' || target.type === 'radio') {
        this._recordAction(target.type === 'checkbox' ? 'checkbox' : 'radio', {
          elementData: this._extractElementData(target),
          inputValue: String(target.checked),
          coordinates: null,
        });
      } else if (target.type === 'file') {
        this._recordAction('file-upload', {
          elementData: this._extractElementData(target),
          inputValue: Array.from(target.files || []).map(f => f.name).join(', '),
          coordinates: null,
        });
      }
    },

    _onKeyDown(e) {
      const key = e.key;
      if (['Enter', 'Tab', 'Escape', 'F5'].includes(key)) {
        this._recordAction('keydown', {
          elementData: this._extractElementData(e.target),
          inputValue: key,
          coordinates: null,
        });
      }
    },

    _onSubmit(e) {
      const form = e.target;
      const formData = {};
      const formElements = form.querySelectorAll('input, select, textarea');
      formElements.forEach(el => {
        if (el.name) {
          const isSensitive = /password|pwd|secret|token|credit|card|cvv/i.test(el.name + (el.type || ''));
          formData[el.name] = isSensitive ? '***' : (el.value || '');
        }
      });

      this._recordAction('form-submit', {
        elementData: this._extractElementData(form),
        inputValue: JSON.stringify(formData),
        coordinates: null,
      });
    },

    _onScroll(e) {
      if (this.scrollTimer) clearTimeout(this.scrollTimer);
      this.scrollTimer = setTimeout(() => {
        this._recordAction('scroll', {
          elementData: this._extractElementData(e.target === document ? document.body : e.target),
          inputValue: JSON.stringify({
            scrollX: window.scrollX,
            scrollY: window.scrollY,
            scrollTop: e.target.scrollTop || 0,
          }),
          coordinates: null,
        });
      }, 500);
    },

    _onDragStart(e) {
      this.dragState = { element: e.target, startX: e.clientX, startY: e.clientY };
    },

    _onDragEnd(e) {
      if (!this.dragState) return;
      this._recordAction('drag', {
        elementData: this._extractElementData(this.dragState.element),
        inputValue: JSON.stringify({
          from: { x: this.dragState.startX, y: this.dragState.startY },
          to: { x: e.clientX, y: e.clientY },
        }),
        coordinates: { x: e.clientX, y: e.clientY },
      });
      this.dragState = null;
    },

    _onDrop(e) {
      this._recordAction('drop', {
        elementData: this._extractElementData(e.target),
        inputValue: null,
        coordinates: { x: e.clientX, y: e.clientY },
      });
    },

    _onFocus(e) {
      const target = e.target;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) {
        this._recordAction('focus', {
          elementData: this._extractElementData(target),
          inputValue: null,
          coordinates: null,
        });
      }
    },

    _onHashChange() {
      this._recordAction('navigation', {
        elementData: null,
        inputValue: window.location.hash,
        coordinates: null,
      });
    },

    _onPopState() {
      this._recordAction('navigation', {
        elementData: null,
        inputValue: window.location.pathname,
        coordinates: null,
      });
    },

    _recordAction(type, { elementData, inputValue, coordinates }) {
      if (!this.isRecording) return;
      const action = {
        type,
        timestamp: Date.now(),
        url: window.location.href,
        pageTitle: document.title,
        coordinates,
        inputValue,
        elementData,
      };
      this.actionQueue.push(action);
    },

    _extractElementData(element) {
      if (!element || element === document || element === window) return null;

      const tagName = element.tagName?.toLowerCase() || '';
      const id = element.id || null;
      const name = element.name || element.getAttribute('name') || null;
      const type = element.type || null;
      const placeholder = element.placeholder || null;
      const className = element.className && typeof element.className === 'string'
        ? element.className.trim()
        : null;
      const text = this._getElementText(element);
      const role = element.getAttribute('role') || null;
      const ariaLabel = element.getAttribute('aria-label') || null;
      const dataTestId = element.getAttribute('data-testid') || element.getAttribute('data-test') || null;

      const attributes = {};
      if (element.attributes) {
        Array.from(element.attributes).forEach(attr => {
          attributes[attr.name] = attr.value;
        });
      }

      const labelText = this._findLabelText(element);
      const parentInfo = element.parentElement ? {
        tagName: element.parentElement.tagName?.toLowerCase(),
        id: element.parentElement.id || null,
        className: element.parentElement.className || null,
      } : null;

      return {
        tagName,
        id,
        name,
        type,
        placeholder,
        text: text?.substring(0, 200),
        className,
        role,
        ariaLabel,
        dataTestId,
        labelText,
        attributes,
        parentInfo,
        xpath: this._getXPath(element),
        cssSelector: this._getCSSSelector(element),
      };
    },

    _getElementText(element) {
      if (!element) return null;
      const tag = element.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') {
        return element.placeholder || element.value || null;
      }
      return element.innerText?.trim().substring(0, 100) ||
        element.textContent?.trim().substring(0, 100) || null;
    },

    _findLabelText(element) {
      if (!element) return null;
      if (element.id) {
        const label = document.querySelector(`label[for="${element.id}"]`);
        if (label) return label.textContent?.trim();
      }
      const parentLabel = element.closest('label');
      if (parentLabel) {
        return parentLabel.textContent?.replace(element.value || '', '').trim();
      }
      const ariaLabelledBy = element.getAttribute('aria-labelledby');
      if (ariaLabelledBy) {
        const labelEl = document.getElementById(ariaLabelledBy);
        if (labelEl) return labelEl.textContent?.trim();
      }
      return null;
    },

    _getXPath(element) {
      if (!element) return null;
      try {
        if (element.id) return `//*[@id="${element.id}"]`;
        const parts = [];
        let node = element;
        while (node && node.nodeType === Node.ELEMENT_NODE) {
          let index = 1;
          let sibling = node.previousElementSibling;
          while (sibling) {
            if (sibling.nodeName === node.nodeName) index++;
            sibling = sibling.previousElementSibling;
          }
          const tagName = node.nodeName.toLowerCase();
          parts.unshift(index > 1 ? `${tagName}[${index}]` : tagName);
          node = node.parentElement;
        }
        return '/' + parts.join('/');
      } catch (e) {
        return null;
      }
    },

    _getCSSSelector(element) {
      if (!element) return null;
      try {
        if (element.id) return `#${CSS.escape(element.id)}`;

        const parts = [];
        let node = element;

        while (node && node !== document.documentElement) {
          let selector = node.tagName.toLowerCase();

          if (node.id) {
            selector = `#${CSS.escape(node.id)}`;
            parts.unshift(selector);
            break;
          }

          const dataTestId = node.getAttribute('data-testid') || node.getAttribute('data-test');
          if (dataTestId) {
            selector = `[data-testid="${dataTestId}"]`;
            parts.unshift(selector);
            break;
          }

          if (node.className && typeof node.className === 'string') {
            const classes = node.className.trim().split(/\s+/).filter(Boolean).slice(0, 2);
            if (classes.length) selector += '.' + classes.join('.');
          }

          const siblings = Array.from(node.parentElement?.children || [])
            .filter(c => c.tagName === node.tagName);
          if (siblings.length > 1) {
            selector += `:nth-child(${Array.from(node.parentElement.children).indexOf(node) + 1})`;
          }

          parts.unshift(selector);
          node = node.parentElement;
        }

        return parts.join(' > ');
      } catch (e) {
        return null;
      }
    },

    _interceptXHR() {
      const recorder = this;
      const OriginalXHR = window.XMLHttpRequest;
      window.XMLHttpRequest = function () {
        const xhr = new OriginalXHR();
        const startTime = Date.now();
        let url = '', method = '';

        const origOpen = xhr.open.bind(xhr);
        xhr.open = function (m, u, ...args) {
          method = m;
          url = u;
          return origOpen(m, u, ...args);
        };

        xhr.addEventListener('loadend', function () {
          if (!recorder.isRecording || url.includes(recorder.apiUrl)) return;
          fetch(`${recorder.apiUrl}/recorder/sessions/${recorder.sessionId}/network-logs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: url.startsWith('http') ? url : window.location.origin + url,
              method,
              status: xhr.status,
              duration: Date.now() - startTime,
              timestamp: Date.now(),
            }),
          }).catch(() => {});
        });

        return xhr;
      };
    },

    _interceptFetch() {
      const recorder = this;
      const originalFetch = window.fetch.bind(window);
      window.fetch = async function (input, init = {}) {
        const startTime = Date.now();
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : '';
        const method = (init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();

        try {
          const response = await originalFetch(input, init);
          if (recorder.isRecording && !url.includes(recorder.apiUrl)) {
            fetch(`${recorder.apiUrl}/recorder/sessions/${recorder.sessionId}/network-logs`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url: url.startsWith('http') ? url : window.location.origin + url,
                method,
                status: response.status,
                duration: Date.now() - startTime,
                timestamp: Date.now(),
              }),
            }).catch(() => {});
          }
          return response;
        } catch (error) {
          throw error;
        }
      };
    },

    _observeDOMMutations() {
      this.mutationObserver = new MutationObserver((mutations) => {
        const significant = mutations.filter(m =>
          m.addedNodes.length > 0 &&
          Array.from(m.addedNodes).some(n => n.nodeType === Node.ELEMENT_NODE && n.tagName !== 'SCRIPT'),
        );
        if (significant.length > 3) {
          this._recordAction('dom-change', {
            elementData: null,
            inputValue: JSON.stringify({ mutations: significant.length }),
            coordinates: null,
          });
        }
      });

      this.mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: false,
      });
    },

    _captureConsoleErrors() {
      const recorder = this;
      const levels = ['error', 'warn', 'log'];
      levels.forEach(level => {
        const original = console[level].bind(console);
        console[level] = function (...args) {
          original(...args);
          if (!recorder.isRecording) return;
          const message = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
          fetch(`${recorder.apiUrl}/recorder/sessions/${recorder.sessionId}/console-logs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ level, message, timestamp: Date.now() }),
          }).catch(() => {});
        };
      });

      window.addEventListener('error', (e) => {
        if (!recorder.isRecording) return;
        fetch(`${recorder.apiUrl}/recorder/sessions/${recorder.sessionId}/console-logs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ level: 'error', message: `${e.message} (${e.filename}:${e.lineno})`, timestamp: Date.now() }),
        }).catch(() => {});
      });
    },

    _startFlushTimer() {
      this.flushTimer = setInterval(() => this._flushQueue(false), 2000);
    },

    async _flushQueue(force = false) {
      if (this.actionQueue.length === 0) return;
      const actions = this.actionQueue.splice(0, force ? this.actionQueue.length : 10);
      for (const action of actions) {
        try {
          await fetch(`${this.apiUrl}/recorder/sessions/${this.sessionId}/actions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(action),
          });
        } catch (e) {
          console.warn('[Recorder] Failed to send action:', e.message);
          this.actionQueue.unshift(action);
          break;
        }
      }
    },
  };

  global.AITestRecorder = AITestRecorder;
})(typeof window !== 'undefined' ? window : global);
