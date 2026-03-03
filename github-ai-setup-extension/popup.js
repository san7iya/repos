const statusEl = document.getElementById("status");
const analysisOutputEl = document.getElementById("analysisOutput");
const platformInfoEl = document.getElementById("platformInfo");
const githubTokenInput = document.getElementById("githubTokenInput");
const saveGithubTokenBtn = document.getElementById("saveGithubTokenBtn");
const easySummaryEl = document.getElementById("easySummary");
const easyStepsEl = document.getElementById("easySteps");
const promptOutputEl = document.getElementById("promptOutput");
const scriptOutputEl = document.getElementById("scriptOutput");
const llmRawOutputEl = document.getElementById("llmRawOutput");
const precheckOutputEl = document.getElementById("precheckOutput");
const runCommandOutputEl = document.getElementById("runCommandOutput");
const troubleshootListEl = document.getElementById("troubleshootList");
const analyzeBtn = document.getElementById("analyzeBtn");
const precheckBtn = document.getElementById("precheckBtn");
const copyPromptBtn = document.getElementById("copyPromptBtn");
const copyScriptBtn = document.getElementById("copyScriptBtn");
const copyRawBtn = document.getElementById("copyRawBtn");
const copyPrecheckBtn = document.getElementById("copyPrecheckBtn");
const copyRunCmdBtn = document.getElementById("copyRunCmdBtn");
const downloadScriptBtn = document.getElementById("downloadScriptBtn");
const providerSelect = document.getElementById("providerSelect");
const applyPresetBtn = document.getElementById("applyPresetBtn");
const endpointInput = document.getElementById("endpointInput");
const modelInput = document.getElementById("modelInput");
const apiKeyInput = document.getElementById("apiKeyInput");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const generateAiBtn = document.getElementById("generateAiBtn");

const DEFAULT_ENDPOINT = "https://api.openai.com/v1/chat/completions";
const DEFAULT_MODEL = "gpt-4o-mini";

const PROVIDER_PRESETS = {
  openai: {
    endpoint: "https://api.openai.com/v1/chat/completions",
    model: "gpt-4o-mini"
  },
  anthropic: {
    endpoint: "https://api.anthropic.com/v1/messages",
    model: "claude-3-5-sonnet-latest"
  },
  groq: {
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    model: "llama-3.3-70b-versatile"
  }
};

const viewState = {
  platformOs: "unknown",
  analysis: null,
  script: ""
};

function detectProviderFromEndpoint(endpoint) {
  const normalized = String(endpoint || "").trim().toLowerCase();

  if (!normalized) {
    return null;
  }

  if (normalized.includes("api.anthropic.com")) {
    return "anthropic";
  }

  if (normalized.includes("api.groq.com")) {
    return "groq";
  }

  if (normalized.includes("api.openai.com")) {
    return "openai";
  }

  return null;
}

function getRuntimeFromAnalysis(analysis) {
  const marker = String(analysis?.markerFile || "").toLowerCase();

  if (marker.endsWith("package.json") || marker.endsWith("yarn.lock") || marker.endsWith("pnpm-lock.yaml")) {
    return "node";
  }

  if (marker.endsWith("requirements.txt") || marker.endsWith("pyproject.toml") || marker.endsWith("pipfile")) {
    return "python";
  }

  return "unknown";
}

function getRunCommandForOs(os) {
  if (os === "win") {
    return "bash ./setup.sh";
  }

  return "chmod +x setup.sh && ./setup.sh";
}

function getPrecheckCommands(runtime, os) {
  if (runtime === "node") {
    return os === "win" ? "node -v\nnpm -v" : "node -v\nnpm -v";
  }

  if (runtime === "python") {
    return os === "win" ? "python --version\npip --version" : "python3 --version\npip3 --version";
  }

  return "node -v\npython --version";
}

function renderEasyMode() {
  const runtime = getRuntimeFromAnalysis(viewState.analysis);
  const marker = viewState.analysis?.markerFile || "unknown";
  const runCmd = getRunCommandForOs(viewState.platformOs);

  let runtimeText = "Mixed or unknown stack";
  if (runtime === "node") {
    runtimeText = "JavaScript/Node.js stack";
  } else if (runtime === "python") {
    runtimeText = "Python stack";
  }

  easySummaryEl.textContent = `Detected ${runtimeText} (marker: ${marker}). Your script is ready to copy or download.`;

  easyStepsEl.innerHTML = "";
  [
    "Click Analyze Repo + Build Prompt.",
    "Click Download setup.sh (or Copy setup.sh).",
    "Open a terminal in your project folder.",
    `Run: ${runCmd}`
  ].forEach((text) => {
    const li = document.createElement("li");
    li.textContent = text;
    easyStepsEl.appendChild(li);
  });

  runCommandOutputEl.value = runCmd;
  precheckOutputEl.value = getPrecheckCommands(runtime, viewState.platformOs);

  const runtimeTip =
    runtime === "node"
      ? "If npm install fails, delete node_modules and package-lock.json, then run npm install again."
      : runtime === "python"
        ? "If pip install fails, activate your virtual environment and retry pip install."
        : "If setup fails, check the generated script for runtime-specific steps.";

  const osTip =
    viewState.platformOs === "win"
      ? "On Windows, run setup.sh using Git Bash or WSL (not plain Command Prompt)."
      : "On macOS/Linux, ensure script permission is set with chmod +x setup.sh.";

  troubleshootListEl.innerHTML = "";
  [
    "If a command is not found, run Pre-check and install missing tools.",
    osTip,
    "If app fails on environment values, edit .env with real credentials.",
    runtimeTip
  ].forEach((text) => {
    const li = document.createElement("li");
    li.textContent = text;
    troubleshootListEl.appendChild(li);
  });
}

function triggerScriptDownload(scriptContent) {
  if (!scriptContent) {
    analysisOutputEl.textContent = "Generate setup.sh first before downloading.";
    return;
  }

  const blob = new Blob([scriptContent], { type: "text/x-shellscript" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "setup.sh";
  link.click();
  URL.revokeObjectURL(url);
}

async function initPlatformInfo() {
  return new Promise((resolve) => {
    chrome.runtime.getPlatformInfo((platformInfo) => {
      const os = platformInfo?.os === "win" ? "win" : "unix";
      viewState.platformOs = os;
      platformInfoEl.textContent =
        os === "win"
          ? "Detected OS: Windows (recommended: Git Bash or WSL for setup.sh)"
          : "Detected OS: macOS/Linux";
      resolve();
    });
  });
}

function sendMessage(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, resolve);
  });
}

function storageGet(keys) {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys, resolve);
  });
}

function storageSet(values) {
  return new Promise((resolve) => {
    chrome.storage.local.set(values, resolve);
  });
}

async function refreshRepoInfo() {
  const response = await sendMessage({ type: "GET_REPO_INFO" });

  if (response?.ok && response.repo) {
    statusEl.textContent = `Detected: ${response.repo.owner}/${response.repo.repo}`;
  } else {
    statusEl.textContent = "Open a GitHub repository tab, then reopen this popup.";
  }
}

async function loadSettings() {
  const saved = await storageGet(["llmProvider", "llmEndpoint", "llmModel", "llmApiKey", "githubToken"]);
  const provider = saved.llmProvider || "openai";
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.openai;
  const resolvedEndpoint = saved.llmEndpoint || preset.endpoint || DEFAULT_ENDPOINT;
  const detectedProvider = detectProviderFromEndpoint(resolvedEndpoint);
  const finalProvider = detectedProvider || provider;
  const finalPreset = PROVIDER_PRESETS[finalProvider] || PROVIDER_PRESETS.openai;

  providerSelect.value = finalProvider;
  endpointInput.value = resolvedEndpoint;
  modelInput.value = saved.llmModel || finalPreset.model || DEFAULT_MODEL;
  apiKeyInput.value = saved.llmApiKey || "";
  githubTokenInput.value = saved.githubToken || "";
}

function applyPreset(provider) {
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.openai;
  endpointInput.value = preset.endpoint;
  modelInput.value = preset.model;
}

function syncProviderFromEndpoint() {
  const detectedProvider = detectProviderFromEndpoint(endpointInput.value);
  if (detectedProvider && providerSelect.value !== detectedProvider) {
    providerSelect.value = detectedProvider;
  }
}

async function copyText(value, buttonEl, successLabel) {
  if (!value) {
    return;
  }

  try {
    await navigator.clipboard.writeText(value);
    const original = buttonEl.textContent;
    buttonEl.textContent = successLabel;
    setTimeout(() => {
      buttonEl.textContent = original;
    }, 1200);
  } catch {
    buttonEl.textContent = "Copy failed";
  }
}

async function saveSettings() {
  await storageSet({
    llmProvider: providerSelect.value,
    llmEndpoint: endpointInput.value.trim(),
    llmModel: modelInput.value.trim(),
    llmApiKey: apiKeyInput.value.trim(),
    githubToken: githubTokenInput.value.trim()
  });
}

saveGithubTokenBtn.addEventListener("click", async () => {
  await storageSet({ githubToken: githubTokenInput.value.trim() });
  const original = saveGithubTokenBtn.textContent;
  saveGithubTokenBtn.textContent = "Token saved";
  setTimeout(() => {
    saveGithubTokenBtn.textContent = original;
  }, 1000);
});

applyPresetBtn.addEventListener("click", async () => {
  applyPreset(providerSelect.value);
  await saveSettings();
  const original = applyPresetBtn.textContent;
  applyPresetBtn.textContent = "Preset applied";
  setTimeout(() => {
    applyPresetBtn.textContent = original;
  }, 1000);
});

saveSettingsBtn.addEventListener("click", async () => {
  await saveSettings();
  const original = saveSettingsBtn.textContent;
  saveSettingsBtn.textContent = "Saved";
  setTimeout(() => {
    saveSettingsBtn.textContent = original;
  }, 1000);
});

endpointInput.addEventListener("input", () => {
  syncProviderFromEndpoint();
});

endpointInput.addEventListener("blur", () => {
  syncProviderFromEndpoint();
});

analyzeBtn.addEventListener("click", async () => {
  analysisOutputEl.textContent = "Analyzing repository...";
  promptOutputEl.value = "";
  scriptOutputEl.value = "";
  llmRawOutputEl.value = "";

  const saved = await storageGet(["githubToken"]);
  const githubToken = saved.githubToken || githubTokenInput.value.trim();

  const response = await sendMessage({
    type: "BUILD_SETUP_GUIDE",
    payload: { branch: "HEAD", token: githubToken }
  });

  if (!response?.ok) {
    analysisOutputEl.textContent = response?.error || "Unknown error";
    return;
  }

  analysisOutputEl.textContent = JSON.stringify(
    {
      repo: response.repo,
      analysis: response.analysis
    },
    null,
    2
  );

  promptOutputEl.value = response.llmPrompt || "";
  scriptOutputEl.value = response.setupScript || "";
  viewState.analysis = response.analysis || null;
  viewState.script = response.setupScript || "";
  renderEasyMode();
  analysisOutputEl.textContent =
    "Draft setup.sh generated. Enter LLM settings only if you want AI-refined output.";
});

precheckBtn.addEventListener("click", () => {
  renderEasyMode();
  analysisOutputEl.textContent = "Pre-check commands updated for your detected stack and OS.";
});

generateAiBtn.addEventListener("click", async () => {
  await saveSettings();

  const endpoint = endpointInput.value.trim();
  const model = modelInput.value.trim();
  const apiKey = apiKeyInput.value.trim();
  const provider = providerSelect.value;
  const prompt = promptOutputEl.value;

  if (!prompt) {
    analysisOutputEl.textContent = "Generate the prompt first using Analyze Repo + Build Prompt.";
    return;
  }

  const missingFields = [];
  if (!endpoint) {
    missingFields.push("endpoint");
  }
  if (!model) {
    missingFields.push("model");
  }
  if (!apiKey) {
    missingFields.push("API key");
  }

  if (missingFields.length > 0) {
    analysisOutputEl.textContent = `Draft setup.sh is ready. For AI generation, missing: ${missingFields.join(", ")}.`;
    return;
  }

  analysisOutputEl.textContent = "Calling LLM and extracting setup.sh...";

  const response = await sendMessage({
    type: "GENERATE_SETUP_WITH_LLM",
    payload: {
      endpoint,
      model,
      apiKey,
      provider,
      prompt
    }
  });

  if (!response?.ok) {
    analysisOutputEl.textContent = response?.error || "LLM generation failed";
    return;
  }

  llmRawOutputEl.value = response.markdown || response.rawOutput || "";

  if (response.script) {
    scriptOutputEl.value = response.script;
    viewState.script = response.script;
    renderEasyMode();
    analysisOutputEl.textContent = "AI generation complete. setup.sh replaced with parsed bash block.";
  } else {
    analysisOutputEl.textContent =
      "AI response received, but no bash code block was detected. Review LLM Raw Output.";
  }
});

copyPromptBtn.addEventListener("click", () => {
  copyText(promptOutputEl.value, copyPromptBtn, "Prompt copied");
});

copyScriptBtn.addEventListener("click", () => {
  copyText(scriptOutputEl.value, copyScriptBtn, "setup.sh copied");
});

copyRawBtn.addEventListener("click", () => {
  copyText(llmRawOutputEl.value, copyRawBtn, "Raw output copied");
});

copyPrecheckBtn.addEventListener("click", () => {
  copyText(precheckOutputEl.value, copyPrecheckBtn, "Pre-check copied");
});

copyRunCmdBtn.addEventListener("click", () => {
  copyText(runCommandOutputEl.value, copyRunCmdBtn, "Run command copied");
});

downloadScriptBtn.addEventListener("click", () => {
  triggerScriptDownload(viewState.script || scriptOutputEl.value);
});

initPlatformInfo().then(() => {
  renderEasyMode();
});
loadSettings();
refreshRepoInfo();
