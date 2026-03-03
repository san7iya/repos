import {
  buildLlmPrompt,
  draftSetupScript,
  fetchRepoFileContent,
  fetchRepoFileTree,
  firstLines,
  inferEntryPoint,
  inferMarkerFile
} from "./utils.js";

const state = {
  currentRepo: null
};

function extractBashScriptFromMarkdown(text) {
  if (!text) {
    return "";
  }

  const bashFenceMatch = text.match(/```(?:bash|sh|shell)\s*([\s\S]*?)```/i);
  if (bashFenceMatch?.[1]) {
    return bashFenceMatch[1].trim();
  }

  const anyFenceMatch = text.match(/```\s*([\s\S]*?)```/);
  if (anyFenceMatch?.[1]) {
    return anyFenceMatch[1].trim();
  }

  if (text.includes("#!/usr/bin/env bash") || text.includes("set -e") || text.includes("set -euo pipefail")) {
    return text.trim();
  }

  return "";
}

function extractMarkdownFromOpenAiLikeResponse(data) {
  const messageContent = data?.choices?.[0]?.message?.content;

  if (typeof messageContent === "string") {
    return messageContent;
  }

  if (Array.isArray(messageContent)) {
    const textParts = messageContent
      .filter((item) => item?.type === "text" && typeof item?.text === "string")
      .map((item) => item.text);

    if (textParts.length > 0) {
      return textParts.join("\n").trim();
    }
  }

  if (typeof data?.output_text === "string") {
    return data.output_text;
  }

  if (Array.isArray(data?.output)) {
    const outputText = data.output
      .flatMap((item) => item?.content || [])
      .filter((content) => content?.type === "output_text" && typeof content?.text === "string")
      .map((content) => content.text)
      .join("\n")
      .trim();

    if (outputText) {
      return outputText;
    }
  }

  return "";
}

function extractMarkdownFromAnthropicResponse(data) {
  if (!Array.isArray(data?.content)) {
    return "";
  }

  const textParts = data.content
    .filter((item) => item?.type === "text" && typeof item?.text === "string")
    .map((item) => item.text);

  return textParts.join("\n").trim();
}

async function requestLlmSetupScript({ endpoint, apiKey, model, prompt, provider = "openai" }) {
  if (!endpoint || !apiKey || !model || !prompt || !provider) {
    throw new Error("endpoint, apiKey, model, and prompt are required.");
  }

  const baseInstruction =
    "You are a DevOps onboarding assistant. Return concise markdown. Always include exactly one bash code block for setup.sh.";
  const normalizedEndpoint = String(endpoint).trim().toLowerCase();
  const isOpenAiResponsesEndpoint =
    provider === "openai" && normalizedEndpoint.includes("/v1/responses");

  let response;

  if (provider === "anthropic") {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        temperature: 0.2,
        system: baseInstruction,
        messages: [
          {
            role: "user",
            content: prompt
          }
        ]
      })
    });
  } else if (isOpenAiResponsesEndpoint) {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        instructions: baseInstruction,
        input: prompt
      })
    });
  } else {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content: baseInstruction
          },
          {
            role: "user",
            content: prompt
          }
        ]
      })
    });
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM request failed (${response.status} ${response.statusText}): ${errorText}`);
  }

  const data = await response.json();
  const markdown =
    provider === "anthropic"
      ? extractMarkdownFromAnthropicResponse(data)
      : extractMarkdownFromOpenAiLikeResponse(data);
  const script = extractBashScriptFromMarkdown(markdown);
  const rawOutput = JSON.stringify(data, null, 2);

  return {
    markdown,
    script,
    rawOutput
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "GITHUB_REPO_DETECTED") {
    state.currentRepo = message.payload;
    return;
  }

  if (message?.type === "GET_REPO_INFO") {
    sendResponse({ ok: true, repo: state.currentRepo });
    return;
  }

  if (message?.type === "FETCH_REPO_TREE") {
    (async () => {
      try {
        if (!state.currentRepo) {
          sendResponse({ ok: false, error: "No GitHub repository detected yet." });
          return;
        }

        const tree = await fetchRepoFileTree(
          state.currentRepo.owner,
          state.currentRepo.repo,
          message.payload?.branch || "HEAD",
          message.payload?.token
        );

        sendResponse({ ok: true, tree, repo: state.currentRepo });
      } catch (error) {
        sendResponse({ ok: false, error: error.message });
      }
    })();

    return true;
  }

  if (message?.type === "BUILD_SETUP_GUIDE") {
    (async () => {
      try {
        if (!state.currentRepo) {
          sendResponse({ ok: false, error: "No GitHub repository detected yet." });
          return;
        }

        const branch = message.payload?.branch || "HEAD";
        const token = message.payload?.token;

        const tree = await fetchRepoFileTree(
          state.currentRepo.owner,
          state.currentRepo.repo,
          branch,
          token
        );

        const markerFile = inferMarkerFile(tree.files);
        const entryPointFile = inferEntryPoint(tree.files);

        const configContent = markerFile
          ? await fetchRepoFileContent(
              state.currentRepo.owner,
              state.currentRepo.repo,
              markerFile,
              token,
              branch
            )
          : null;

        const entryPointContent = entryPointFile
          ? await fetchRepoFileContent(
              state.currentRepo.owner,
              state.currentRepo.repo,
              entryPointFile,
              token,
              branch
            )
          : null;

        const entryPointSnippet = firstLines(entryPointContent, 50);

        const llmPrompt = buildLlmPrompt({
          repo: state.currentRepo,
          files: tree.files,
          markerFile,
          configContent,
          entryPointFile,
          entryPointSnippet
        });

        const setupScript = draftSetupScript({
          files: tree.files,
          markerFile,
          entryPointFile
        });

        sendResponse({
          ok: true,
          repo: state.currentRepo,
          analysis: {
            markerFile,
            entryPointFile,
            fileCount: tree.files.length,
            truncated: tree.truncated
          },
          llmPrompt,
          setupScript,
          configContent,
          entryPointSnippet
        });
      } catch (error) {
        sendResponse({ ok: false, error: error.message });
      }
    })();

    return true;
  }

  if (message?.type === "GENERATE_SETUP_WITH_LLM") {
    (async () => {
      try {
        const endpoint = message.payload?.endpoint;
        const apiKey = message.payload?.apiKey;
        const model = message.payload?.model;
        const provider = message.payload?.provider || "openai";
        const prompt = message.payload?.prompt;

        const llmResult = await requestLlmSetupScript({
          endpoint,
          apiKey,
          model,
          provider,
          prompt
        });

        sendResponse({ ok: true, ...llmResult });
      } catch (error) {
        sendResponse({ ok: false, error: error.message });
      }
    })();

    return true;
  }
}
);