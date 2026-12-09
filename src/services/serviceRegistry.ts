/**
 * Service Registry
 * Centralized registration of all services to the DI container
 */

import * as vscode from 'vscode';
import { SyncDescriptor } from '../di/descriptors';
import { IInstantiationServiceBuilder } from '../di/instantiationServiceBuilder';

// Import all services
import { ILogService, LogService } from './logService';
import { IConfigurationService, ConfigurationService } from './configurationService';
import { IFileSystemService, FileSystemService } from './fileSystemService';
import { IWorkspaceService, WorkspaceService } from './workspaceService';
import { ITabsAndEditorsService, TabsAndEditorsService } from './tabsAndEditorsService';
import { ITerminalService, TerminalService } from './terminalService';
import { ITelemetryService, TelemetryService, NullTelemetryService } from './telemetryService';
import { INotificationService, NotificationService } from './notificationService';
import { IDialogService, DialogService } from './dialogService';
import { IWebViewService, WebViewService } from './webViewService';

// Claude services
import { IClaudeSdkService, ClaudeSdkService } from './backend/ClaudeSdkService';
import { IEndpointService, EndpointService } from './endpoints/endpointService';
import { IEndpointHealthService, EndpointHealthService } from './endpoints/health';
import { IAgentService, AgentService } from './agents/agentService';
import { IClaudeSessionService, ClaudeSessionService } from './backend/ClaudeSessionService';
import { IClaudeAgentService, ClaudeAgentService } from './backend/ClaudeAgentService';

/**
 * Register all services to the builder
 *
 * @param builder - Instantiation service builder
 * @param context - VSCode extension context
 */
export function registerServices(
	builder: IInstantiationServiceBuilder,
	context: vscode.ExtensionContext
): void {
	const isTestMode = context.extensionMode === vscode.ExtensionMode.Test;

	// Core services
	builder.define(ILogService, new SyncDescriptor(LogService));
	builder.define(IConfigurationService, new SyncDescriptor(ConfigurationService));
	builder.define(IFileSystemService, new SyncDescriptor(FileSystemService));

	// Workspace services
	builder.define(IWorkspaceService, new SyncDescriptor(WorkspaceService));
	builder.define(ITabsAndEditorsService, new SyncDescriptor(TabsAndEditorsService));
	builder.define(ITerminalService, new SyncDescriptor(TerminalService));

	// Extension services
	// Use Null implementation in test mode
	builder.define(ITelemetryService, isTestMode
		? new SyncDescriptor(NullTelemetryService)
		: new SyncDescriptor(TelemetryService)
	);
	builder.define(INotificationService, new SyncDescriptor(NotificationService));
	builder.define(IDialogService, new SyncDescriptor(DialogService));

	// WebView service
	builder.define(IWebViewService, new SyncDescriptor(WebViewService, [context]));

	// Hermes agents: persona, scoped tools, MCP scope, per-agent endpoint.
	builder.define(IAgentService, new SyncDescriptor(AgentService));

	// Endpoint profiles (BYO gateway). Must be defined before the SDK service,
	// which asks it for the environment of every spawned CLI process.
	builder.define(IEndpointService, new SyncDescriptor(EndpointService, [context]));

	// What each endpoint's models did when they were actually asked to serve.
	// After the endpoint service, which it reads profiles and secrets from.
	builder.define(IEndpointHealthService, new SyncDescriptor(EndpointHealthService, [context]));

	// Claude services
	builder.define(IClaudeSdkService, new SyncDescriptor(ClaudeSdkService, [context]));
	builder.define(IClaudeSessionService, new SyncDescriptor(ClaudeSessionService));
	builder.define(IClaudeAgentService, new SyncDescriptor(ClaudeAgentService));
}

// Export all service interfaces for convenience
export {
	IAgentService,
	IEndpointService,
	IEndpointHealthService,
	ILogService,
	IConfigurationService,
	IFileSystemService,
	IWorkspaceService,
	ITabsAndEditorsService,
	ITerminalService,
	ITelemetryService,
	INotificationService,
	IDialogService,
	IWebViewService,
	IClaudeSdkService,
	IClaudeSessionService,
	IClaudeAgentService
};
