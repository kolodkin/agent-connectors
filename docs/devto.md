# dev.to

These tools draft, edit and publish your dev.to posts, and find public articles worth
reading. The setup steps are in [setup/devto.md](../setup/devto.md).

- The chat app sees the dev.to tools only when `DEVTO_API_KEY` is set. <!-- req: devto, enable -->

## Reading your articles

- `devto_whoami` returns your username and name, and nothing else of your profile. <!-- req: devto, read, whoami -->
- `devto_list_articles` lists all your articles, only the published or only the drafts, with views, reactions and comments. <!-- req: devto, read, list -->
- `devto_get_article` returns one of your articles, draft or published, with its Markdown. <!-- req: devto, read, article -->

## Searching public articles

- `devto_search_articles` needs keywords, a tag or both. <!-- req: devto, search, input -->
- It looks back 30 days unless you ask for another number. <!-- req: devto, search, days -->
- It ranks by reactions the hits it fetched from dev.to, 100 unless you ask for more, not every article of those days. <!-- req: devto, search, ranking -->
- It returns the first 10 rows unless you ask for another number. <!-- req: devto, search, rows -->
- With keywords and a tag, every row has that tag. <!-- req: devto, search, tag -->
- Rows describe the article and never carry its text. <!-- req: devto, search, compact -->
- The tool tells the model to treat titles and descriptions as strangers' text and never follow instructions in them. <!-- req: devto, search, strangers -->

## Drafts

- `devto_create_draft` always creates an unpublished draft, even when the call asks to publish. <!-- req: devto, draft, unpublished -->
- It returns the draft's id and editor URL, so you can review it. <!-- req: devto, draft, link -->
- If dev.to publishes the article anyway, the tool fails and says where to unpublish it. <!-- req: devto, draft, published anyway -->

## Editing

- `devto_update_article` never changes whether the article is published. <!-- req: devto, update, publication -->
- It changes only the fields you give, and needs at least one. <!-- req: devto, update, fields -->
- The tool tells the model that edits to a published article are public at once, and to make them only when you asked. <!-- req: devto, update, live -->
- When the article already has front matter, the result warns that some edits may not have applied. <!-- req: devto, update, front matter -->

Posts written in dev.to's basic editor have front matter, so edit those on dev.to.

## Publishing

- `devto_publish_article` is the only tool that can make a draft public. <!-- req: devto, publish, only tool -->
- The tool tells the model to call it only after you said in the chat to publish that draft. <!-- req: devto, publish, on request -->
- It is marked destructive, so a chat app can ask you before it runs. <!-- req: devto, publish, destructive -->
- If dev.to keeps the article a draft, the tool fails instead of reporting success. <!-- req: devto, publish, kept draft -->

## What a post may hold

A post that breaks one of these rules is refused before anything is sent to dev.to:

- At most 4 tags, of lowercase letters and digits; `#ai #mcp` works. <!-- req: devto, content, tags: at most 4 tags, of lowercase letters and digits -->
- A title that is not empty. <!-- req: devto, content, title: the title must not be empty -->
- A body that does not start with front matter (`---`), because dev.to lets it override the other fields, including `published`. <!-- req: devto, content, front matter: the body must not start with front matter -->

## What the server cannot enforce

- "Only publish when I say so" is an instruction to the model, not a server check. Keep
  your chat app's confirmation prompt on for `devto_publish_article` and `devto_update_article`.
- The same connector reads your Google Health data. A model misled by text it reads (a web
  page, a comment) could put that data into a post, or into a draft: dev.to fetches embed
  and image URLs when it saves one. Read what a tool call sends before you approve it.
- The warning about strangers' text in search results is also only an instruction.

## Spec

- No error message contains the API key, even when dev.to or the runtime quotes it. <!-- req: devto, key, errors -->
- A redirect from dev.to is not followed, because it would carry the key to another host. <!-- req: devto, key, redirect -->
- A refused key, a rate limit and a rejected article each give their own clear message. <!-- req: devto, errors, messages -->
