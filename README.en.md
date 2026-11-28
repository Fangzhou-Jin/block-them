# Block Them

[中文](README.md)

A Chrome extension that adds a one-click block button next to avatars on X (Twitter), plus a list you can block in bulk. Blocking uses the official block list of the account you are already logged in with.

## Install

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked**
4. Select this repository folder (the one that contains `manifest.json`)

## Use

1. Open [x.com](https://x.com) and log in
2. A block button appears next to avatars in the timeline and on profiles. Click it to block that account
3. Open the extension popup to add an `@handle` or profile URL, then block one person or the whole list

## Notes

- Only **X** is implemented for now. `platforms/` is set up so other platforms can be added later
- You must be logged in to X. If you are signed out or the session has expired, the extension asks you to log in again
- Bulk blocking runs one account at a time, with a short pause, to reduce the chance of rate limits
