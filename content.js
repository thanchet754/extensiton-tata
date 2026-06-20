// Auto Answer Solver Content Script
let enabled = false;
let delay = 300;
let wrongChar = 'z';
let autoEnter = true;
let keyword = 'Đáp án:';
let inputSelector = '';

let wrongAttemptsTyped = 0;
let lastTypedAnswer = null;
let lastTypedGroupId = null;
let charCount = 0;
let timerId = null;

// Initialize settings from storage
chrome.storage.local.get({
  enabled: false,
  delay: 300,
  wrongChar: 'z',
  autoEnter: true,
  keyword: 'Đáp án:',
  inputSelector: '',
  charCount: 0
}, function(items) {
  enabled = items.enabled;
  delay = items.delay;
  wrongChar = items.wrongChar;
  autoEnter = items.autoEnter;
  keyword = items.keyword;
  inputSelector = items.inputSelector;
  charCount = items.charCount;

  if (enabled) {
    startSolver();
  }
});

// Listen for updates from popup
chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
  if (request.action === "updateSettings") {
    const oldEnabled = enabled;
    
    enabled = request.settings.enabled;
    delay = request.settings.delay;
    wrongChar = request.settings.wrongChar;
    autoEnter = request.settings.autoEnter;
    keyword = request.settings.keyword;
    inputSelector = request.settings.inputSelector;

    console.log("Auto Solver: Settings updated", request.settings);

    if (enabled && !oldEnabled) {
      // Reset counters on fresh start
      charCount = 0;
      wrongAttemptsTyped = 0;
      lastTypedAnswer = null;
      lastTypedGroupId = null;
      chrome.storage.local.set({ charCount, lastAnswer: '-' });
      chrome.runtime.sendMessage({ action: "updateStats", charCount, lastAnswer: '-' }).catch(() => {});
      startSolver();
    } else if (!enabled) {
      stopSolver();
    }
  }
});

function startSolver() {
  if (timerId) clearTimeout(timerId);
  console.log("Auto Solver: Started loop");
  runLoop();
}

function stopSolver() {
  if (timerId) {
    clearTimeout(timerId);
    timerId = null;
  }
  console.log("Auto Solver: Stopped loop");
}

function runLoop() {
  if (!enabled) return;

  try {
    const activeQBox = document.querySelector('.qBox:not(.hide)');
    if (!activeQBox) {
      console.log("Auto Solver: Active question box not found. Retrying in 1s...");
      timerId = setTimeout(runLoop, 1000);
      return;
    }

    const input = activeQBox.querySelector('input[type="text"]');
    if (!input) {
      console.log("Auto Solver: Input element not found. Retrying in 1s...");
      timerId = setTimeout(runLoop, 1000);
      return;
    }

    const activeSpan = activeQBox.querySelector('span.danger');
    const activeGroupId = activeSpan ? activeSpan.getAttribute('groupid') : null;

    // Try to extract answer directly from DOM (Instant Hack)
    const alignedAnswers = getAlignedAnswers();

    if (alignedAnswers && activeSpan && activeGroupId) {
      const correctChar = alignedAnswers[activeGroupId];

      if (correctChar) {
        if (lastTypedGroupId !== activeGroupId || lastTypedAnswer !== correctChar) {
          console.log(`Auto Solver [DOM Hack]: Inputting correct character "${correctChar}" for slot ${activeGroupId}`);
          simulateInput(input, correctChar);
          lastTypedAnswer = correctChar;
          lastTypedGroupId = activeGroupId;
          wrongAttemptsTyped = 0; // Reset fallback counter

          charCount++;
          chrome.storage.local.set({ charCount, lastAnswer: correctChar });
          chrome.runtime.sendMessage({ action: "updateStats", charCount, lastAnswer: correctChar }).catch(() => {});
        } else {
          console.log("Auto Solver: Waiting for UI update after typing correct character...");
        }
        timerId = setTimeout(runLoop, delay);
        return;
      }
    }

    // Fallback: Use "Type wrong character twice" strategy
    const answerInfo = findAnswerElement(keyword);

    if (answerInfo) {
      const detectedAnswer = answerInfo.answer;

      if (lastTypedGroupId !== activeGroupId || lastTypedAnswer !== detectedAnswer) {
        console.log(`Auto Solver [Fallback]: Found answer "${detectedAnswer}". Inputting...`);
        simulateInput(input, detectedAnswer);
        lastTypedAnswer = detectedAnswer;
        if (activeGroupId) lastTypedGroupId = activeGroupId;
        wrongAttemptsTyped = 0;
        
        charCount++;
        chrome.storage.local.set({ charCount, lastAnswer: detectedAnswer });
        chrome.runtime.sendMessage({ action: "updateStats", charCount, lastAnswer: detectedAnswer }).catch(() => {});
      } else {
        console.log("Auto Solver: Answer already typed, waiting for system to accept it...");
      }
    } else {
      // No answer found.
      // If the active slot changed, we reset the mistake counter
      if (activeGroupId && lastTypedGroupId !== activeGroupId) {
        console.log("Auto Solver: Active slot changed. Resetting for next character.");
        lastTypedGroupId = activeGroupId;
        lastTypedAnswer = null;
        wrongAttemptsTyped = 0;
      }

      if (wrongAttemptsTyped < 2) {
        console.log(`Auto Solver: Typing wrong character "${wrongChar}" (Attempt ${wrongAttemptsTyped + 1}/2)`);
        simulateInput(input, wrongChar);
        wrongAttemptsTyped++;
      } else {
        console.log("Auto Solver: Waiting for answer element to appear...");
      }
    }
  } catch (error) {
    console.error("Auto Solver: Error in loop", error);
  }

  timerId = setTimeout(runLoop, delay);
}

function getAlignedAnswers() {
  try {
    const activeQBox = document.querySelector('.qBox:not(.hide)');
    if (!activeQBox) return null;

    const qBoxes = Array.from(document.querySelectorAll('.qBox'));
    const activeIndex = qBoxes.indexOf(activeQBox);
    if (activeIndex === -1 || activeIndex === qBoxes.length - 1) {
      // Last question - no next question to extract from
      return null;
    }

    const nextQBox = qBoxes[activeIndex + 1];
    const nextQTextEl = nextQBox.querySelector('.qText');
    if (!nextQTextEl) return null;

    // Get completed sentence from the next question's text
    const nextHtml = nextQTextEl.innerHTML;
    const parts = nextHtml.split(/<br\s*\/?>\s*<br\s*\/?>/i);
    if (parts.length < 2) return null;
    
    const completedHistory = parts[0].split(/<br\s*\/?>/i).map(s => s.replace(/<[^>]*>/g, '').trim()).filter(Boolean);
    if (completedHistory.length < 2) return null;
    
    // The second-to-last item is the completed English sentence
    let completedSentence = completedHistory[completedHistory.length - 2];
    completedSentence = completedSentence.replace(/^\d+\.\s*/, ''); // Strip question numbers
    
    // Get the blank sentence from active QBox
    const activeQTextEl = activeQBox.querySelector('.qText');
    if (!activeQTextEl) return null;
    
    const activeHtml = activeQTextEl.innerHTML;
    let blankEnglishHtml = "";
    
    if (activeHtml.includes("<br><br>") || activeHtml.includes("<br>\n<br>") || activeHtml.includes("<br>\r\n<br>") || /<br\s*\/?>\s*<br\s*\/?>/i.test(activeHtml)) {
      const activeParts = activeHtml.split(/<br\s*\/?>\s*<br\s*\/?>/i);
      if (activeParts.length >= 2) {
        const blankParts = activeParts[1].split(/<br\s*\/?>/i);
        blankEnglishHtml = blankParts[0];
      }
    } else {
      // First question case: no history, split on first <br> to separate English from translation
      const blankParts = activeHtml.split(/<br\s*\/?>/i);
      blankEnglishHtml = blankParts[0];
    }

    if (!blankEnglishHtml) return null;

    // Align blanks with completed text
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = blankEnglishHtml;
    
    let completedIndex = 0;
    const answers = {};
    let isFirstTextNode = true;
    
    for (const node of tempDiv.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        let text = node.textContent;
        if (isFirstTextNode) {
          text = text.replace(/^\d+\.\s*/, ''); // Strip question numbers
          isFirstTextNode = false;
        }
        
        let textIdx = 0;
        while (textIdx < text.length && completedIndex < completedSentence.length) {
          const textChar = text[textIdx];
          const completedChar = completedSentence[completedIndex];
          
          if (isWhitespace(textChar)) {
            textIdx++;
            while (completedIndex < completedSentence.length && isWhitespace(completedSentence[completedIndex])) {
              completedIndex++;
            }
          } else if (textChar === completedChar) {
            textIdx++;
            completedIndex++;
          } else {
            completedIndex++;
          }
        }
      } else if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'SPAN' && node.hasAttribute('groupid')) {
        const groupid = node.getAttribute('groupid');
        
        while (completedIndex < completedSentence.length && isWhitespace(completedSentence[completedIndex])) {
          completedIndex++;
        }
        
        if (completedIndex < completedSentence.length) {
          answers[groupid] = completedSentence[completedIndex];
          completedIndex++;
        }
      }
    }
    return answers;
  } catch (e) {
    console.error("Auto Solver: Error in getAlignedAnswers", e);
    return null;
  }
}

function isWhitespace(char) {
  return char === ' ' || char === '\n' || char === '\r' || char === '\t' || char === '\xa0';
}

function findInputElement() {
  if (inputSelector) {
    try {
      const el = document.querySelector(inputSelector);
      if (el) return el;
    } catch (e) {
      console.error("Auto Solver: Invalid CSS Selector", e);
    }
  }

  // Target rootlearning.vn active question box first
  const activeQBox = document.querySelector('.qBox:not(.hide)');
  if (activeQBox) {
    const input = activeQBox.querySelector('input[type="text"]');
    if (input && !input.disabled) return input;
  }

  // Fallback: search activeElement
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
    if (!active.disabled && active.type !== 'hidden' && active.type !== 'checkbox' && active.type !== 'radio') {
      return active;
    }
  }

  // Fallback: search first visible input
  const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]), textarea'));
  const visibleInputs = inputs.filter(el => {
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.offsetWidth > 0 && el.offsetHeight > 0 && !el.disabled;
  });

  if (visibleInputs.length > 0) {
    return visibleInputs[0];
  }

  return null;
}

function findAnswerElement(kw) {
  if (!kw) return null;
  const kwLower = kw.toLowerCase();

  // Target rootlearning.vn active question box first
  const activeQBox = document.querySelector('.qBox:not(.hide)');
  if (activeQBox) {
    const hintEl = activeQBox.querySelector('div[id^="aHint-"]');
    if (hintEl) {
      const text = hintEl.textContent.trim();
      if (text.toLowerCase().includes(kwLower)) {
        const idx = text.toLowerCase().indexOf(kwLower);
        const remainder = text.substring(idx + kw.length).trim();
        const match = remainder.match(/^(\S+)/);
        if (match) {
          return { element: hintEl, answer: match[1] };
        }
      }
    }
  }

  // Fallback: search all nodes on page
  const elements = Array.from(document.querySelectorAll('p, div, span, b, strong, li, td, font, em, i, section'));
  const matches = [];

  for (const el of elements) {
    const text = el.textContent.trim();
    if (text.toLowerCase().includes(kwLower)) {
      matches.push(el);
    }
  }

  if (matches.length === 0) return null;

  // Sort by text length ascending to target the smallest, most specific node
  matches.sort((a, b) => a.textContent.length - b.textContent.length);

  const targetEl = matches[0];
  const text = targetEl.textContent.trim();
  const idx = text.toLowerCase().indexOf(kwLower);

  if (idx !== -1) {
    const remainder = text.substring(idx + kw.length).trim();
    const match = remainder.match(/^(\S+)/);
    if (match) {
      return { element: targetEl, answer: match[1] };
    }
  }

  return null;
}

function simulateInput(input, value) {
  input.focus();
  
  // Set value and trigger basic input/change events
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));

  // Simulate keypresses to trigger website listeners
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    const charCode = char.charCodeAt(0);
    const keyEventOpts = {
      key: char,
      code: 'Key' + char.toUpperCase(),
      keyCode: charCode,
      which: charCode,
      bubbles: true
    };
    input.dispatchEvent(new KeyboardEvent('keydown', keyEventOpts));
    input.dispatchEvent(new KeyboardEvent('keypress', keyEventOpts));
    input.dispatchEvent(new KeyboardEvent('keyup', keyEventOpts));
  }

  if (autoEnter) {
    // Dispatch Enter key events after a short delay so keypresses register first
    setTimeout(() => {
      const enterOpts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true };
      input.dispatchEvent(new KeyboardEvent('keydown', enterOpts));
      input.dispatchEvent(new KeyboardEvent('keypress', enterOpts));
      input.dispatchEvent(new KeyboardEvent('keyup', enterOpts));

      // Attempt to submit container form if it exists
      if (input.form) {
        const submitBtn = input.form.querySelector('button[type="submit"], input[type="submit"]');
        if (submitBtn) {
          submitBtn.click();
        }
      }
    }, 50);
  }
}
