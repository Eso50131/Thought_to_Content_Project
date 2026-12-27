# Publishing boundary (P4)

P4 prepares a platform-ready package and a manual publishing checklist. It does not auto-post to Xiaohongshu, Bilibili, Douyin, or other platforms.

Before a user manually posts:
- confirm the current platform's allowed image count, ratio, size, caption length, and AI disclosure flow from the creator UI / official help;
- use the platform's built-in AI content declaration when applicable;
- keep a copy of the exact published title, caption, cover, image order, tags, and publication timestamp;
- do not store platform passwords, cookies, session tokens, or private account credentials in Skills or Markdown;
- only create a `publishing_record` after the user provides the publication result or explicitly asks to record it.

Any future API-based publishing adapter belongs to P5 and must use an official, authorized interface with explicit account permission. No browser-cookie automation or unofficial publishing endpoint is assumed.
