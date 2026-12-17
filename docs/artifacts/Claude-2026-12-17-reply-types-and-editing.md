# Stage review: reply types and editing a reply (2026-12-17)

Under a collaboration item the four quick buttons and the "Record as a decision" checkbox are one drop-down, and a person can correct a reply they wrote. Posts keep their quick buttons.

```mermaid
flowchart TD
  A[Write a reply] --> B{Reply type}
  B -->|Comment, Question, Backlog| S[Send: stored with that type]
  B -->|Decision| S2[Send: stored, listed under Decisions]
  B -->|Approve| R[Send: approve the item, then store the note]
  B -->|Change request| C[Send: send the item back, then store the note]
  S --> E[Pencil, author only: change text or type, marked edited]
  S2 --> E
  R --> T[Pencil, author only: change text only]
  C --> T
```

## Rules
- Approve and Change request run only on Send. An edit can neither make nor undo either one.
- Decision, Approval and ChangeRequest need `collaboration.review`.
- Only the author edits a reply; the server enforces it and tells the client which replies are editable.
- An edit overwrites the text; the previous wording is not shown anywhere.

## Built
- Foundation: kinds, `PUT /api/collaboration/{id}/comments/{entryId}`, seed `029-comment-edited`.
- Client: `projects/collaboration` conversation component and service.

## Verified
- Foundation suite, app .NET suite and client unit tests pass.
- Not checked in a browser.

## Test
1. Open a Developer item: the box is ready to type and the drop-down says Comment.
2. Send a Question: it shows a Question label.
3. Click the pencil on it, change the text, set the type to Backlog, Save: label changes and it says (edited).
4. Choose Approve, leave the box empty, Send: the item is approved and the reply says "Approved.".
5. Click the pencil on that reply: the text can change, there is no type to pick.
6. On a reply from Copilot or Claude there is no pencil.
7. Send a Decision: it appears under Admin > Decisions.

## Next
Stage 3: tags on collaboration items, a Tags link under Collaboration, a list filter, and AI access to both (and to editing its own replies).
