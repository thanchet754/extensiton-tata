document.addEventListener('DOMContentLoaded', function() {
  const toggle = document.getElementById('enableToggle');
  const delayInput = document.getElementById('delay');
  const wrongCharInput = document.getElementById('wrongChar');
  const autoEnterInput = document.getElementById('autoEnter');
  const keywordInput = document.getElementById('keyword');
  const selectorInput = document.getElementById('inputSelector');
  
  const statusText = document.getElementById('statusText');
  const lastAnswerSpan = document.getElementById('lastAnswer');
  const charCountSpan = document.getElementById('charCount');

  function updateStatusUI(enabled) {
    if (enabled) {
      statusText.textContent = "Đang chạy";
      statusText.className = "status-val status-active";
    } else {
      statusText.textContent = "Đang dừng";
      statusText.className = "status-val status-inactive";
    }
  }

  // Load saved settings
  chrome.storage.local.get({
    enabled: false,
    delay: 300,
    wrongChar: 'z',
    autoEnter: true,
    keyword: 'Đáp án:',
    inputSelector: '',
    lastAnswer: '-',
    charCount: 0
  }, function(items) {
    toggle.checked = items.enabled;
    delayInput.value = items.delay;
    wrongCharInput.value = items.wrongChar;
    autoEnterInput.checked = items.autoEnter;
    keywordInput.value = items.keyword;
    selectorInput.value = items.inputSelector;
    
    updateStatusUI(items.enabled);
    lastAnswerSpan.textContent = items.lastAnswer;
    charCountSpan.textContent = items.charCount + ' ký tự';
  });

  // Save settings on changes
  function saveSettings() {
    const settings = {
      enabled: toggle.checked,
      delay: parseInt(delayInput.value, 10) || 300,
      wrongChar: wrongCharInput.value || 'z',
      autoEnter: autoEnterInput.checked,
      keyword: keywordInput.value || 'Đáp án:',
      inputSelector: selectorInput.value
    };

    chrome.storage.local.set(settings, function() {
      updateStatusUI(settings.enabled);
      
      // Notify content script in the current active tab
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (tabs[0] && tabs[0].id) {
          chrome.tabs.sendMessage(tabs[0].id, {
            action: "updateSettings",
            settings: settings
          }).catch(err => {
            // Silence errors if content script is not loaded
            console.log("Tab is not ready or extension disabled on this tab.");
          });
        }
      });
    });
  }

  // Bind change events to save settings
  toggle.addEventListener('change', saveSettings);
  delayInput.addEventListener('change', saveSettings);
  wrongCharInput.addEventListener('change', saveSettings);
  autoEnterInput.addEventListener('change', saveSettings);
  keywordInput.addEventListener('change', saveSettings);
  selectorInput.addEventListener('change', saveSettings);

  // Listen for progress updates from content script
  chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
    if (message.action === "updateStats") {
      if (message.lastAnswer !== undefined) {
        lastAnswerSpan.textContent = message.lastAnswer;
      }
      if (message.charCount !== undefined) {
        charCountSpan.textContent = message.charCount + ' ký tự';
      }
    }
  });
});
