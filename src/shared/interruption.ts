import type { PageInterruption, PageInterruptionKind } from "./types";

const RATE_LIMIT_PATTERNS = [
  /\btoo many requests\b/i,
  /\brate[-\s]?limit(?:ed|ing)?\b/i,
  /\b429\b/,
  /\brequest limit (?:exceeded|reached)\b/i,
  /\bunusual traffic\b/i,
  /\bplease (?:wait|slow down)\b/i,
  /\bretry after\b/i,
  /\btemporarily blocked\b/i,
];

const ROBOT_PATTERNS = [
  /\bcaptcha\b/i,
  /\brecaptcha\b/i,
  /\bhcaptcha\b/i,
  /\bturnstile\b/i,
  /\bare you (?:a )?(?:robot|human)\b/i,
  /\bnot a robot\b/i,
  /\bverify (?:that )?you are (?:a )?human\b/i,
  /\bhuman verification\b/i,
  /\bbot (?:check|verification|detection)\b/i,
  /\bsecurity check\b/i,
  /\bchecking (?:your browser|if the site connection is secure)\b/i,
  /\bjust a moment\b/i,
  /\battention required\b/i,
  /\bcomplete the (?:security )?challenge\b/i,
  /\bchallenge-platform\b/i,
  /\bcf-chl\b/i,
];

const ACCESS_PATTERNS = [
  /\baccess denied\b/i,
  /\brequest blocked\b/i,
  /\byou (?:have been|are) blocked\b/i,
  /\b403 forbidden\b/i,
  /\bforbidden\b/i,
];

const CHALLENGE_URL =
  /(?:[?&](?:__cf_chl|cf_chl)|cdn-cgi\/challenge-platform|\/(?:captcha|challenge)(?:[/?#]|$))/i;

const TITLE_SIGNAL =
  /\b(?:captcha|robot|human|challenge|security|verification|blocked|too many requests|rate limit)\b/i;

const MESSAGES: Record<PageInterruptionKind, string> = {
  rate_limit:
    "The site rate-limited this page. Wait for the limit to pass, then retry the page.",
  captcha:
    "The site requested a robot or human check. Complete the check in the runner tab, then retry the page.",
  challenge:
    "The site interrupted the page with a security challenge. Complete it in the runner tab, then retry the page.",
  access_denied:
    "The site blocked access to this page. Confirm access in the runner tab, then retry the page.",
};

export interface InterruptionSignal {
  url: string;
  title: string;
  text: string;
  hasChallengeFrame?: boolean;
  hasChallengeForm?: boolean;
}

/**
 * Detect common robot, captcha, rate-limit, and access-block pages.
 *
 * Matching a phrase alone is not enough: the page must also be short, look
 * like a challenge page structurally, or name the interruption in its title.
 * This avoids pausing on ordinary articles that merely mention captchas.
 */
export function detectInterruptionSignal(input: InterruptionSignal): PageInterruption | null {
  const title = input.title.trim();
  const text = input.text.trim();
  const haystack = `${title}\n${text.slice(0, 8000)}\n${input.url}`;
  const shortPage = text.length < 5000;
  const structurallyChallenged = Boolean(
    input.hasChallengeFrame || input.hasChallengeForm || CHALLENGE_URL.test(input.url),
  );
  const confident = shortPage || structurallyChallenged || TITLE_SIGNAL.test(title);

  const rateLimit = firstMatch(RATE_LIMIT_PATTERNS, haystack);
  if (rateLimit && confident) {
    return interruption("rate_limit", rateLimit);
  }

  const robot = firstMatch(ROBOT_PATTERNS, haystack);
  if (robot && confident) {
    return interruption(structurallyChallenged ? "captcha" : "challenge", robot);
  }

  if (structurallyChallenged && shortPage) {
    return interruption("challenge");
  }

  const access = firstMatch(ACCESS_PATTERNS, haystack);
  if (access && confident) {
    return interruption("access_denied", access);
  }

  return null;
}

function interruption(kind: PageInterruptionKind, detail?: string): PageInterruption {
  return { kind, message: MESSAGES[kind], detail };
}

function firstMatch(patterns: RegExp[], value: string): string | undefined {
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (match) return match[0];
  }
  return undefined;
}
