export const coreChecks = ['verify-credentials.ts', 'verify-access.ts', 'verify-hosted.ts', 'verify-hiding.ts'];

export const scenarioModules = {
  'verify-reads.ts': ['S2.1', 'S2.2', 'S2.3', 'S2.4'],
  'verify-writes.ts': ['S3.1', 'S3.2'],
  'verify-pulls.ts': ['S3.3', 'S3.4'],
  'verify-repositories-releases.ts': ['S3.5', 'S4.1'],
  'verify-transfers-values.ts': ['S4.2', 'S4.3'],
  'verify-stage-five.ts': ['S5.1', 'S5.2'],
  'verify-local.ts': ['S6.1', 'S6.2'],
  'verify-discovery.ts': ['S6.3', 'S6.4'],
};
