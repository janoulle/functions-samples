# Full Text search via Algolia

This template shows how to enable full text search on Cloud Firestore documents by using an [Algolia](https://algolia.com) hosted search service.

## Functions Code

See file [functions/index.js](functions/index.js) for the code.

The dependencies are listed in [functions/package.json](functions/package.json).

## Sample Cloud Firestore Structure

As an example we'll be using a secure note structure:

```
/notes
    /note-123456
        text: "This is my first note...",
        author: "FIREBASE_USER_ID"
    /note-123457
        text: "This is my second note entry...",
        author: "FIREBASE_USER_ID"
        tags: ["some_category"]
```

Whenever a new note is created or modified a Function sends the content to be indexed to the Algolia instance.

To securely search notes, a user is issued a [Secured API Key](https://www.algolia.com/doc/guides/security/api-keys/#secured-api-keys) from Algolia which
limits which documents they can search through.

## Setting up the sample

For setup and overview, please see the [Full Text Search Solution](https://firebase.google.com/docs/firestore/solutions/search) in the
Cloud Firestore documentation.


## Browser route and safety limits

Set `ALGOLIA_APP_ID` in `public/index.js`. The default authenticated mode keeps
`ALGOLIA_SEARCH_KEY` empty. Firebase Hosting supplies the Firebase SDK setup;
the client requests `/search-key` on that same site. The Hosting rewrite sends
the full path to the function, which accepts `/search-key` and the original `/`
route. Deploy Hosting and Functions together when releasing this change.

The server waits for Firebase token verification before issuing a key. It uses
the verified `uid` and quotes that value in the author filter. Other browser
origins receive no CORS read permission. Key responses use `private, no-store`.
The page renders search results as text and does not log note data, keys or raw
provider failures. Failed searches clear stale results and allow retry. Saving
a note does not erase text entered while the earlier save is pending.

The optional unauthenticated mode remains explicit: supply a search key only
for an index that is intended to be public. It does not provide private-note
access control. No live index or key permission has been verified here.

This historical sample is not ready to deploy unchanged. Node 8 and its
libraries are obsolete. Service-wide request and cost limits remain required.
Algolia facet values ignore case, while Firebase user IDs are case-sensitive.
Quoting a filter does not resolve that mismatch. A production index policy and
any data migration must address it before release. See the repository's
[security status](../README.md#security-and-validation-status) and the current
[Algolia filter rules](https://www.algolia.com/doc/api-reference/api-parameters/filters).
