import type { UIMessage } from "ai";
import type { RetrievedChunk } from "./rag";

// Custom metadata we attach to assistant messages so the client UI can render
// citation chips. Populated by /api/chat/route.ts on the start event.
export type StoicMessageMetadata = {
  sources?: RetrievedChunk[];
};

export type StoicUIMessage = UIMessage<StoicMessageMetadata>;
