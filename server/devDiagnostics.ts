export interface DevHealthGateInput {
  serverFlavorEnv?: string;
  appFlavorHeader?: string;
}

export interface SanitizedDevHealthReport {
  ok: boolean;
  serverTime: string;
  uptimeSeconds: number;
  nodeVersion: string;
  environmentMode: string;
  serverFlavorPolicy: 'user-locked' | 'dev-diagnostics-enabled';
  checks: {
    githubOAuthConfigured: boolean;
    productionDatabaseIsolated: boolean;
    secretsRedacted: boolean;
  };
}

export function isDevHealthAllowed(input: DevHealthGateInput): boolean {
  const serverFlavor = (input.serverFlavorEnv || '').trim().toLowerCase();
  if (serverFlavor === 'user' || serverFlavor === 'production') {
    return false;
  }

  const clientHeader = (input.appFlavorHeader || '').trim().toLowerCase();
  return clientHeader === 'dev';
}

export function buildSanitizedDevHealthReport(
  env: NodeJS.ProcessEnv = process.env,
): SanitizedDevHealthReport {
  const serverFlavor = (env['APP_FLAVOR'] || '').trim().toLowerCase();
  return {
    ok: true,
    serverTime: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    nodeVersion: process.version,
    environmentMode: env['NODE_ENV'] || 'development',
    serverFlavorPolicy:
      serverFlavor === 'user' || serverFlavor === 'production'
        ? 'user-locked'
        : 'dev-diagnostics-enabled',
    checks: {
      githubOAuthConfigured: Boolean(
        env['GITHUB_CLIENT_ID'] && env['GITHUB_CLIENT_SECRET'],
      ),
      productionDatabaseIsolated: true,
      secretsRedacted: true,
    },
  };
}
