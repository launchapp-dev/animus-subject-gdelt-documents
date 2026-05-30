# animus-subject-gdelt-documents

GDELT DOC 2.0 news documents subject backend plugin for Animus.

This plugin uses the public GDELT DOC 2.0 API to expose global news article search results as Animus subjects.

## Usage

```sh
animus plugin install launchapp-dev/animus-subject-gdelt-documents
```

Optional environment:

- `GDELT_QUERY`: DOC 2.0 search query, default `climate change`
- `GDELT_API_URL`: API URL, default `https://api.gdeltproject.org/api/v2/doc/doc`
- `GDELT_TIMESPAN`: search window such as `1day`, `1week`, or `24h`, default `1day`
- `GDELT_SORT`: sort mode, default `datedesc`
- `GDELT_LOCAL_QUERY`: local post-fetch text filter
- `GDELT_LIMIT`: max documents from 1 to 250, default `25`

Subject IDs are deterministic URL hashes from the configured result page:

```sh
GDELT_QUERY="climate change" animus subject list --kind gdelt.document --limit 5
```

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run manifest
```
