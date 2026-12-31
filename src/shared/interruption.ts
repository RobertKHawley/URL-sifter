import type { PageInterruption, PageInterruptionKind } from "./types";

const RATE_LIMIT_PATTERNS = [
  /\btoo many requests\b/i,
  /\b429 too many requests\b/i,
  /\brequest limit (?:exceeded|reached)\b/i,
  /\bunusual traffic\b/i,
  /\byou (?:have been|are) rate[-\s]?limited\b/i,
  /\bretry after\b/i,
  /\btemporarily blocked\b/i,
  /\bplease (?:wait|slow down)\b/i,
];

const RATE_LIMIT_TITLE_SIGNAL =
  /\b(?:429|too many requests|rate[-\s]?limit(?:ed|ing)?|request limit)\b/i;

/** Explicit instructions that only appear on a real challenge page. */
const ROBOT_INSTRUCTION_PATTERNS = [
  /\bverify (?:that )?you are (?:a )?(?:human|robot)\b/i,
  /\bverify (?:that )?you are not a robot\b/i,
  /\bare you (?:a )?(?:robot|human)\b/i,
  /\bconfirm (?:that )?you are (?:a )?human\b/i,
  /\bcomplete the (?:security )?challenge\b/i,
  /\bchecking (?:your browser|if the site connection is secure)\b/i,
  /\bhuman verification (?:is )?required\b/i,
  /\bbot (?:check|verification|detection) required\b/i,
  /\bplease (?:complete|solve|finish) (?:the )?(?:captcha|challenge|verification)\b/i,
  /\bsolve (?:the )?(?:captcha|challenge)\b/i,
];

/**
 * Weak signals that only count when the title or challenge structure already
 * says the page is a robot check. In particular, "not a robot" is ordinary
 * prose on plenty of normal pages (for example application acknowledgements).
 */
const ROBOT_HINT_PATTERNS = [
  /\bcaptcha\b/i,
  /\brecaptcha\b/i,
  /\bhcaptcha\b/i,
  /\bturnstile\b/i,
  /\bjust a moment\b/i,
  /\battention required\b/i,
  /\benable javascript and cookies\b/i,
  /\bchallenge-platform\b/i,
  /\bcf-chl\b/i,
];

const STRONG_ROBOT_TITLE_SIGNAL =
  /^(?:just a moment|attention required|security check|checking your browser|human verification|verify (?:that )?you are (?:a )?human|robot check|are you (?:a )?(?:robot|human)|challenge-platform|cf-chl)\b/i;

const WEAK_ROBOT_TITLE_SIGNAL =
  /\b(?:captcha|recaptcha|hcaptcha|turnstile)\b/i;

const ACCESS_PATTERNS = [
  /\baccess denied\b/i,
  /\brequest blocked\b/i,
  /\byou (?:have been|are) (?:blocked|denied)\b/i,
  /\b403 forbidden\b/i,
  /\bforbidden\b/i,
];

const ACCESS_TITLE_SIGNAL =
  /\b(?:access denied|forbidden|request blocked|you (?:have been|are) (?:blocked|denied))\b/i;

const CHALLENGE_URL =
  /(?:[?&](?:__cf_chl|cf_chl)|cdn-cgi\/challenge-platform|^(?:https?:\/\/[^/]+)?\/(?:captcha|challenge)(?:[/?#]|$))/i;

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
  /** Visible text of the main content region, when the page has one. */
  mainText?: string;
  hasChallengeFrame?: boolean;
  hasChallengeForm?: boolean;
}

/**
 * Detect common robot, captcha, rate-limit, and access-block pages.
 *
 * A phrase alone is not enough. The page must have actual blocking evidence:
 * an explicit challenge instruction, a challenge title/structure, or a short
 * block notice. This avoids pausing on ordinary pages that merely mention
 * robots, captchas, or rate limits.
 */
export function detectInterruptionSignal(input: InterruptionSignal): PageInterruption | null {
  const title = input.title.trim();
  const text = input.text.trim();
  const content = (input.mainText?.trim() || text).slice(0, 8000);
  const titleAndContent = `${title}\n${content}`;
  const shortPage = text.length < 5000;
  const shortNotice = content.length < 1500;
  const urlChallenge = CHALLENGE_URL.test(input.url);
  const structurallyChallenged = Boolean(
    input.hasChallengeFrame || input.hasChallengeForm || urlChallenge,
  );

  const rateTitle = RATE_LIMIT_TITLE_SIGNAL.test(title);
  const rateLimit = firstMatch(RATE_LIMIT_PATTERNS, titleAndContent);
  if (rateLimit && (rateTitle || (shortPage && shortNotice))) {
    return interruption("rate_limit", rateLimit);
  }

  const strongRobotTitle = STRONG_ROBOT_TITLE_SIGNAL.test(title);
  const weakRobotTitle = WEAK_ROBOT_TITLE_SIGNAL.test(title);
  const robotInstruction = firstMatch(ROBOT_INSTRUCTION_PATTERNS, titleAndContent);
  if (
    robotInstruction &&
    (shortPage || structurallyChallenged || strongRobotTitle || weakRobotTitle)
  ) {
    return interruption(
      structurallyChallenged ? "captcha" : "challenge",
      robotInstruction,
    );
  }

  const robotHint = firstMatch(ROBOT_HINT_PATTERNS, titleAndContent);
  if (
    strongRobotTitle &&
    (structurallyChallenged || (shortPage && (robotHint || text.length < 400)))
  ) {
    return interruption(
      structurallyChallenged ? "captcha" : "challenge",
      robotHint,
    );
  }

  if (
    weakRobotTitle &&
    structurallyChallenged &&
    shortPage &&
    content.length < 1200
  ) {
    return interruption("captcha", robotHint);
  }

  if (urlChallenge && shortPage) {
    return interruption("captcha");
  }

  const accessTitle = ACCESS_TITLE_SIGNAL.test(title);
  const access = firstMatch(ACCESS_PATTERNS, titleAndContent);
  if (access && (accessTitle || (shortPage && shortNotice))) {
    return interruption("access_denied", access);
  }

  return null;
}

export function manualInterruption(): PageInterruption {
  return {
    kind: "challenge",
    message:
      "You marked this page as interrupted during manual selection. Resolve the issue in the runner tab, then retry or skip the page.",
    detail: "Site interrupted (manual).",
    manual: true,
  };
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
