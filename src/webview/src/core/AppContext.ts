import { signal } from 'alien-signals';
import type { ConnectionManager } from './ConnectionManager';
import type { SelectionRange } from './Session';
import type { ShowNotificationRequest, OpenURLRequest } from '../../../shared/messages';

export interface CommandAction {
  id: string;
  label: string;
  description?: string;
  hasChevron?: boolean;
}

interface RegisteredCommand {
  action: CommandAction;
  section: string;
  handler: () => void;
}

const COMMAND_SECTION_ORDER = [
  'Slash Commands'
] as const;
type CommandSection = (typeof COMMAND_SECTION_ORDER)[number] | string;

export class CommandRegistry {
  private readonly actions = new Map<string, RegisteredCommand>();
  private readonly sections = new Map<CommandSection, CommandAction[]>();

  registerAction(action: CommandAction, section: CommandSection, handler: () => void): () => void {
    const registeredSection = this.normaliseSection(section);
    this.actions.set(action.id, { action, section: registeredSection, handler });

    const current = this.sections.get(registeredSection) ?? [];
    const index = current.findIndex((item) => item.id === action.id);
    if (index >= 0) {
      current[index] = action;
    } else {
      current.push(action);
    }
    if (registeredSection === 'Slash Commands') {
      current.sort((a, b) => a.label.localeCompare(b.label));
    }
    this.sections.set(registeredSection, current);

    return () => {
      this.actions.delete(action.id);
      const list = this.sections.get(registeredSection);
      if (list) {
        const position = list.findIndex((item) => item.id === action.id);
        if (position >= 0) {
          list.splice(position, 1);
        }
      }
    };
  }

  executeCommand(id: string): void {
    const entry = this.actions.get(id);
    entry?.handler();
  }

  getCommandsBySection(): Record<string, CommandAction[]> {
    const result: Record<string, CommandAction[]> = {};
    for (const section of COMMAND_SECTION_ORDER) {
      const actions = this.sections.get(section);
      if (actions && actions.length > 0) {
        result[section] = [...actions];
      }
    }
    for (const [section, actions] of this.sections.entries()) {
      if (
        !(COMMAND_SECTION_ORDER as readonly string[]).includes(section as string) &&
        actions.length > 0
      ) {
        result[section] = [...actions];
      }
    }
    return result;
  }

  getActionHandler(id: string): (() => void) | undefined {
    return this.actions.get(id)?.handler;
  }

  private normaliseSection(section: CommandSection): CommandSection {
    if (COMMAND_SECTION_ORDER.includes(section as any)) {
      return section;
    }
    return section;
  }
}

export class AppContext {
  readonly commandRegistry = new CommandRegistry();
  readonly currentSelection = signal<SelectionRange | undefined>(undefined);
  readonly assetUris = signal<Record<string, { light: string; dark: string }> | undefined>(
    undefined
  );

  constructor(private readonly connectionManager: ConnectionManager) {}

  // 文件打开能力
  readonly fileOpener = {
    open: async (filePath: string, location?: any) => {
      const connection = await this.connectionManager.get();
      await connection.openFile(filePath, location);
    },
    openContent: async (content: string, fileName: string, editable: boolean) => {
      const connection = await this.connectionManager.get();
      return connection.openContent(content, fileName, editable);
    }
  };

  showNotification(
    message: string,
    severity: ShowNotificationRequest['severity'],
    buttons?: string[],
    onlyIfNotVisible?: boolean
  ): Promise<string | undefined> {
    return this.connectionManager
      .get()
      .then((connection) =>
        connection.showNotification(message, severity, buttons, onlyIfNotVisible)
      );
  }

  safeFocus(element: HTMLElement): void {
    if (document.activeElement === document.body && element) {
      element.focus();
    }
  }

  /**
   * The official `viewSession`, handed to the context at construction
   * (`new gB1(z,Z,async(E,I)=>{await q.activateSessionFromServer(E,I)},…)`).
   * `useRuntime` assigns it once the session store exists, the way the official
   * closes over a store it assigns just after.
   */
  viewSession?: (sessionId: string, initialPrompt?: string) => Promise<boolean>;

  /**
   * The official `forkConversation($,J,Z)` (step 25):
   *
   *   async forkConversation($,J,Z){
   *     let Y=this.comms.connection.value;
   *     if(Y){let X=Y.config.value?.openNewInTab,
   *           Q=await Y.forkConversation($,Z);
   *           if(X)this.startNewConversationTab(J,Q); else this.viewSession(Q,J)}
   *     return ""}
   *
   * `$` is the source session, `J` the prompt text the user forked at, and `Z`
   * the message to fork up to. The new conversation opens with that prompt
   * waiting in the composer -- the fork stops *before* the message you picked,
   * so you can edit it and send it again.
   *
   * **The `openNewInTab` branch is not ported**, deliberately. It needs
   * `new_conversation_tab` to carry the forked `sessionId` (the official sends
   * `{type:"new_conversation_tab",initialPrompt:$,sessionId:J}`), and KodAct's
   * request has no such field, its handler only focuses the chat view, and its
   * host hardcodes `openNewInTab: false` (`handlers.ts`, `const openNewInTab = false`).
   * A branch that cannot be reached and would open the wrong conversation if it
   * ever were is worse than one that is absent, so KodAct always takes the
   * `viewSession` path. Recorded in the step-25 results.
   */
  async forkConversation(sessionId: string, promptText: string, resumeSessionAt?: string): Promise<void> {
    const connection = this.connectionManager.connection();
    if (!connection) return;
    const forked = await connection.forkConversation(sessionId, resumeSessionAt);
    await this.viewSession?.(forked, promptText);
  }

  startNewConversationTab(initialPrompt?: string): boolean {
    const connection = this.connectionManager.connection();
    if (connection?.config()?.openNewInTab) {
      void connection.startNewConversationTab(initialPrompt);
      return true;
    }
    return false;
  }

  /** The official `openOutputPanel(){let $=this.comms.connection.value;if($)$.openOutputPanel()}`. */
  openOutputPanel(): void {
    const connection = this.connectionManager.connection();
    if (connection) void connection.openOutputPanel();
  }

  renameTab(title: string): boolean {
    const connection = this.connectionManager.connection();
    if (connection?.config()?.openNewInTab) {
      void connection.renameTab(title);
      return true;
    }
    return false;
  }

  openURL(url: OpenURLRequest['url']): void {
    void this.connectionManager.get().then((connection) => connection.openURL(url));
  }

  get platform(): string {
    const connection = this.connectionManager.connection();
    return connection?.config()?.platform ?? 'macos';
  }

}
