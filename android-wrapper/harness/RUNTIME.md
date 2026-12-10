# Mobile runtime integration — work in progress

Architecture reference: https://github.com/ccch1mneyyy/dsh-go (AGPL-3.0; architecture only, no implementation/assets imported). DSH Go uses an app-installed Ubuntu/glibc rootfs, Node, complete DSH, PRoot compatibility startup and a DSH Web API client. See its README build and runtime sections. Retain our existing Capacitor UI and signing identity. Direct Android/bionic Node is not the default strategy; native npm modules need separate verification. See also https://github.com/sorsama/dsh-mobile-runtime for independently layered rootfs design.

Target: app-private glibc ARM64 rootfs, native packaged PRoot and loader, separately versioned full upstream DSH distribution, private authenticated IPC and supervised lifecycle. No root, external Termux, broad filesystem bind or public network listener. PRoot is a compatibility mechanism, not an enforceable security sandbox. Do not run model-selected shell or native code until the actual isolation boundary and approvals are validated.

Acceptance (internal gates, not individual end-user releases):
1. Real SDK mock round trip both protocols, retain full dependency resolution and fixture diagnostics.
2. Build full ARM64 Linux candidate with upstream npm package, SDK, Node; audit all native dependencies, package lifecycle scripts, upstream licenses and hashes. Candidate artifact is not an Android runtime.
3. Package reviewed PRoot binaries and loader for Android ABI, private app data layout, verified manifest and safe installation/rollback. Test startup/shutdown on Android without user credentials.
4. Dedicated authenticated SDK bridge, user-selected API profile and exact credential route, request cancellation, durable task journal, structured events, approvals, plugins/MCP/Skills. Ordinary chat stays independent.
5. Optional Shizuku or self-connected ADB capability backend: native status and explicit system authorization first, separate scoped tools only after user approval, no blanket privileged Harness process.
6. Device acceptance, regression, signed APK. No publication until gates pass; branch is independent from stable main.

Scope: image input through supported API, ordinary image OCR and documents/files remain allowed; no dedicated multimodal engine, local VLM, video pipeline or image generation system. Roleplay remains subsequent. Preserve package identity, API profiles, data and fixed signing.

This branch currently introduces Shizuku permission broker and ARM64 candidate builder only. No device commands, ADB connection, Android PRoot installer, runnable on-device agent, or advertised working Agent toggle. Shizuku permission by itself is not authorization for device actions.
