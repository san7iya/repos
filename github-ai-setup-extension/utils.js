const GITHUB_API_BASE = "https://api.github.com";

export const MARKER_FILES = [
  "requirements.txt",
  "pyproject.toml",
  "poetry.lock",
  "Pipfile",
  "environment.yml",
  "package.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "go.mod",
  "pom.xml",
  "build.gradle",
  "Cargo.toml",
  "Gemfile",
  "composer.json"
];

const ENTRY_POINT_CANDIDATES = [
  "main.py",
  "app.py",
  "index.py",
  "manage.py",
  "server.py",
  "index.js",
  "app.js",
  "main.js",
  "index.ts",
  "main.ts",
  "main.go",
  "src/main.go",
  "src/main/java",
  "Program.cs"
];

function buildGitHubApiUrl(path, params = {}) {
  const url = new URL(`${GITHUB_API_BASE}${path}`);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, String(value));
    }
  });

  return url.toString();
}

function encodeGitHubPath(path) {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export async function fetchRepoFileTree(owner, repo, branch = "HEAD", token) {
  if (!owner || !repo) {
    throw new Error("Both owner and repo are required.");
  }

  const url = buildGitHubApiUrl(`/repos/${owner}/${repo}/git/trees/${branch}`, {
    recursive: 1
  });

  const headers = {
    Accept: "application/vnd.github+json"
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, { headers });

  if (!response.ok) {
    const errorText = await response.text();
    const remaining = response.headers.get("x-ratelimit-remaining");
    const reset = response.headers.get("x-ratelimit-reset");
    const resetText = reset ? new Date(Number(reset) * 1000).toLocaleString() : "unknown";
    const rateLimitHint =
      remaining === "0"
        ? ` Rate limit reached. Reset at: ${resetText}. Add a GitHub token in the extension to increase limit.`
        : "";
    throw new Error(
      `GitHub API request failed (${response.status} ${response.statusText}): ${errorText}${rateLimitHint}`
    );
  }

  const data = await response.json();

  return {
    sha: data.sha,
    truncated: data.truncated,
    files: Array.isArray(data.tree)
      ? data.tree.map((item) => ({
          path: item.path,
          type: item.type,
          sha: item.sha,
          size: item.size,
          url: item.url
        }))
      : []
  };
}

export function inferMarkerFile(files) {
  const filePaths = new Set(
    (files || []).filter((item) => item.type === "blob").map((item) => item.path)
  );

  for (const marker of MARKER_FILES) {
    if (filePaths.has(marker)) {
      return marker;
    }
  }

  for (const marker of MARKER_FILES) {
    const nestedMatch = [...filePaths].find((path) => path.endsWith(`/${marker}`));
    if (nestedMatch) {
      return nestedMatch;
    }
  }

  return null;
}

export function inferEntryPoint(files) {
  const filePaths = (files || [])
    .filter((item) => item.type === "blob")
    .map((item) => item.path);

  for (const candidate of ENTRY_POINT_CANDIDATES) {
    const exact = filePaths.find((path) => path === candidate);
    if (exact) {
      return exact;
    }
  }

  for (const candidate of ENTRY_POINT_CANDIDATES) {
    const nested = filePaths.find((path) => path.endsWith(`/${candidate}`));
    if (nested) {
      return nested;
    }
  }

  const fallback = filePaths.find((path) => /(^|\/)main\.(py|js|ts|go)$/i.test(path));
  return fallback || null;
}

export async function fetchRepoFileContent(owner, repo, filePath, token, branch = "HEAD") {
  if (!filePath) {
    return null;
  }

  const encodedPath = encodeGitHubPath(filePath);
  const url = buildGitHubApiUrl(`/repos/${owner}/${repo}/contents/${encodedPath}`, { ref: branch });

  const headers = {
    Accept: "application/vnd.github+json"
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, { headers });

  if (!response.ok) {
    return null;
  }

  const data = await response.json();
  if (!data?.content || data?.encoding !== "base64") {
    return null;
  }

  try {
    return atob(data.content.replace(/\n/g, ""));
  } catch {
    return null;
  }
}

export function firstLines(content, maxLines = 50) {
  if (!content) {
    return "";
  }

  return content.split(/\r?\n/).slice(0, maxLines).join("\n");
}

export function buildLlmPrompt({ repo, files, markerFile, configContent, entryPointFile, entryPointSnippet }) {
  const safeFiles = (files || []).map((item) => ({
    path: item.path,
    type: item.type,
    sha: item.sha,
    size: item.size,
    url: item.url
  }));

  const payload = {
    repo,
    fileCount: safeFiles.length,
    firstFiles: safeFiles.slice(0, 200),
    markerFile,
    configContent: configContent || "",
    entryPointFile: entryPointFile || "",
    entryPointSnippet: entryPointSnippet || ""
  };

  return `System Role: > You are an expert DevOps Engineer and Technical Onboarding Specialist. Your goal is to help a non-technical beginner set up a GitHub repository that has no README or documentation.

Input Provided:

File Tree: A list of all files in the repository.

Primary Config Content: The raw text from the main configuration file found (e.g., package.json, requirements.txt, go.mod, etc.).

Entry Point Snippet: (Optional) The first 50 lines of the main entry file (e.g., app.py, index.js).

Your Task:
Analyze the provided data and generate a "One-Click Setup Script" and a "Plain English Explanation."

Output Format:

🔍 Tech Stack Identification
Primary Language: [e.g., Python 3.10+]

Framework/Library: [e.g., Flask, React, OpenCV]

Database/External Tools: [e.g., SQLite, Docker]

🚀 Automated Setup Script
Provide a single, copy-pasteable Bash script (setup.sh) that:

Checks for necessary runtimes (Node/Python).

Installs all dependencies.

Creates dummy .env files if environment variables are detected in the code.

Provides the final command to launch the app.

💡 Beginner's Guide (The "Why")
Explain in 3 simple bullet points what this script is doing (e.g., "It's downloading the 'ingredients' your computer needs to run this software").

Data for Analysis:
${JSON.stringify(payload, null, 2)}`;
}

export function draftSetupScript({ files, markerFile, entryPointFile }) {
  const filePaths = new Set((files || []).filter((item) => item.type === "blob").map((item) => item.path));
  const hasPackageJson = markerFile?.endsWith("package.json") || filePaths.has("package.json");
  const hasRequirementsTxt = markerFile?.endsWith("requirements.txt") || filePaths.has("requirements.txt");
  const hasPyProject = markerFile?.endsWith("pyproject.toml") || filePaths.has("pyproject.toml");
  const entry = entryPointFile || "";

  if (hasPackageJson) {
    return `#!/usr/bin/env bash
set -euo pipefail

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required. Install Node 18+ and rerun."
  exit 1
fi

if [ -f package-lock.json ]; then
  npm ci
elif [ -f yarn.lock ]; then
  yarn install --frozen-lockfile
elif [ -f pnpm-lock.yaml ]; then
  pnpm install --frozen-lockfile
else
  npm install
fi

if [ ! -f .env ]; then
  cat > .env <<'EOF'
# Add real values as needed
NODE_ENV=development
EOF
fi

if [ -f package.json ] && grep -q '"dev"' package.json; then
  npm run dev
else
  npm start
fi`;
  }

  if (hasRequirementsTxt || hasPyProject || /\.py$/i.test(entry)) {
    const runTarget = entry || "main.py";
    const installCmd = hasRequirementsTxt
      ? "pip install -r requirements.txt"
      : hasPyProject
        ? "pip install ."
        : "pip install pandas numpy scikit-learn";

    return `#!/usr/bin/env bash
set -euo pipefail

if ! command -v python3 >/dev/null 2>&1 && ! command -v python >/dev/null 2>&1; then
  echo "Python 3.10+ is required. Install Python and rerun."
  exit 1
fi

PYTHON_BIN="$(command -v python3 || command -v python)"
"$PYTHON_BIN" -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip setuptools wheel
${installCmd}

if [ ! -f .env ]; then
  cat > .env <<'EOF'
# Add real values as needed
ENV=development
EOF
fi

python ${runTarget}`;
  }

  return `#!/usr/bin/env bash
set -euo pipefail

echo "Could not infer stack with high confidence."
echo "Run the generated AI prompt and paste the returned setup.sh in this popup."`;
}
