# Stage review: collaboration tags (2026-12-17)

Branch `claude-collab-tags` in this repo and `Adventures.Foundation`. Not merged, not deployed.

## What was built
- Collaboration items have **Tags** (checkboxes on the item, with a box to add a new one). The list has a Tags column and a Tags filter.
- **Collaboration > Tags** in the menu lists, renames and deletes them. They are a type of their own (seed 030), separate from the blog's tags.
- A **copy** button on the Id field of a saved item (any editor that shows a Guid `Id`).
- AI access over MCP: `tags` on `create_collaboration_item` and `update_collaboration_item`, tag names in every list and read, and a new tool `edit_collaboration_comment` for a reply the AI wrote itself. Changing only the tags keeps an approval.

```mermaid
flowchart LR
    H[You: item editor] -->|tick or add| T[(CollaborationTag)]
    A[AI: MCP tools] -->|tags by name| T
    I[Collaboration item] -->|Tags| T
    F[List filter: Tags = Beta] --> I
    A -->|edit_collaboration_comment| R[Its own replies only]
```

## Test it after deploy
1. Admin > Collaboration, open an item. The copy icon is at the right of the **Id** field: click it and paste somewhere.
2. On the same item type `Beta` in **Add to Tags**, press Add, then Save.
3. Back on the list, choose **Tags: Beta**. Only that item shows. Choose **All**.
4. Collaboration > **Tags**: `Beta` is listed. Try adding `beta` again: it is refused as a duplicate.
5. Untick `Beta` on the item and Save: it leaves the filtered list.

## Verified
- Full test suites pass: Foundation, `AiBlogResearch.slnx`, client unit tests.

## Not verified
- Not run in a browser, and the MCP tools not called against a running server.
- Seed 030 has not been applied to the live database (it applies on first start after deploy; it only adds schema).

## Known limits
- One filter at a time on the list (Kind or Tags), as the grid works today.
