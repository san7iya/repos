function extractGitHubRepoFromUrl(url = window.location.href) {
  const parsed = new URL(url);

  if (parsed.hostname !== "github.com") {
    return null;
  }

  const segments = parsed.pathname.split("/").filter(Boolean);

  if (segments.length < 2) {
    return null;
  }

  const [owner, repo] = segments;
  return { owner, repo };
}

const repoInfo = extractGitHubRepoFromUrl();

if (repoInfo) {
  chrome.runtime.sendMessage({
    type: "GITHUB_REPO_DETECTED",
    payload: repoInfo
  });
}
