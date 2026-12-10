# Android wrapper
The application embeds the original MIT web assets. Native shell is generated in CI.
For fixed signing, add repository Actions secret ANDROID_SIGNING_BUNDLE (JSON with keystore: base64 PKCS12 and password; alias chatdemo). Keep a private offline backup. Never commit or disclose the secret.
Without the secret, CI fails rather than generating a temporary signed APK. Export existing chat history before uninstalling a differently signed APK.
Run Build Android APK with publish=true to publish a stable signed release after testing. The app checks GitHub Releases on startup and in settings. Increment APP_VERSION in src/services/updates.ts for future builds; versionCode and asset names are derived automatically.
Generic OpenAI and Anthropic endpoints require HTTPS; native Android chat and model discovery do not require WebView CORS support. They currently support text only. DeepSeek extensions, including ASR/TTS, file IDs, search and prefill, are not portable. Changing endpoint clears the key; do not reuse keys across providers. User-selected endpoint receives the text chat history.

Model discovery uses Android HTTPS networking with redirects disabled and bounded response size. Generic chat streaming uses Android HTTPS directly, with bounded pull-based SSE transfer and cancellation. Browser builds retain fetch. Official DeepSeek-specific transport remains unchanged. The model list is cached locally for the current service/key; unsupported model-list routes allow manual IDs.

Generic chat failures show sanitized HTTP status or native network stage. TLS validation and redirect restrictions remain enabled.

Optional reasoning and web search fields are protocol-specific, configurable in provider settings and sent only when toggled on. Provider/model support is required. Native streaming uses OkHttp cancellation and guarded cleanup. The About panel shows the latest Android process exit reason and a timestamp-only UI error marker locally.

Generic API context now sends device date/time, timezone, language, selected model routing label and user-configured place in standard system messages. Location can be omitted and is not GPS. Generic titles are generated locally from the first prompt. DeepSeek-only attachment IDs are never silently omitted from a generic conversation; prefill-only controls are hidden on unsupported providers.

Standard API usage is normalized across Anthropic start/delta events; supported OpenAI URL annotations and Anthropic citation events are mapped to local citation blocks. Unavailable DeepSeek-specific speech settings and top-up actions are not presented as generic provider functions. Generic attachments, ASR/TTS and prefill require dedicated adapters and remain unsupported.

Generic provider delivery modes: true SSE (default) or complete JSON followed by explicitly labeled local playback. If the server returns a complete JSON response to an SSE request, the same response is played locally without resubmission. A rejected or interrupted request is not automatically retried for compatibility. Local playback does not represent model thinking duration. Compatibility is currently only for generic OpenAI Chat Completions and Anthropic Messages protocols. Native idle read timeout is 300 seconds; network and upstream limits still apply.

Visual output pacing is separate from network transport. Live SSE and compatibility playback both reveal received Unicode code points gradually (24 ms base interval, adaptive catch-up and render-cost backoff). The complete received content remains in the chat store. Completed replies drain the display backlog within approximately 700 ms; historical, interrupted, hidden-tab and reduced-motion rendering bypass animation. No request is resent for display effects.

Reasoning/preamble playback must finish before final answer playback begins, even if the network has already finished. Collapsing the reasoning panel releases the display gate for that reply; reopening shows received reasoning immediately. Network reception and storage are not gated. Stop/error/history bypass playback delays.

Scroll ownership: native touch, wheel and scrollbar interactions suspend automatic bottom following through momentum; layout/Markdown updates share a single animation-frame follow request. Resume by returning toward the bottom or using the latest-message button. JSON compatibility responses enter the message store in full before playback, allowing skip to immediately reveal received text. Skip disables animation for the current reply only, without aborting SSE. Waiting elapsed time and local playback are labeled separately. Full incremental Markdown parsing is not implemented; adaptive render-cost pacing remains in place.
