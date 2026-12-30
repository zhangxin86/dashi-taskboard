export function postEmbeddedHostMessage(message: Record<string, unknown>): void;
export function installEmbeddedExternalLinkHandler(getProjectId: () => string): () => void;
export function setEmbeddedFrameChallenge(challenge: string): void;
