import { setGlobalOptions } from 'firebase-functions/v2/options';

setGlobalOptions({
    region: 'australia-southeast1',
    timeoutSeconds: 120,
    memory: '1GiB'
});

// Translation API functions
export { encryptServerCredential } from './api/encryptServerCredential.mjs';
export { aiTranslate } from './api/aiTranslate.mjs';
export { markTranslationBad } from './api/markTranslationBad.mjs';
export { logTranslation } from './api/logTranslation.mjs';
export { retranslate } from './api/retranslate.mjs';
export { processTranslationStats } from './api/processTranslationStats.mjs';
export { processTranslationErrors } from './api/processTranslationErrors.mjs';

// Journal & Destiny API functions
// Journal chat is retired; no callable backend is exported.
// export { startBungieOAuth, bungieOAuthCallback } from './api/oauth.mjs';
// export { getChallenges } from './api/getChallenges.mjs';
// export { aiSuggest } from './api/aiSuggest.mjs';

// export { rebuildTranslationStats } from './api/rebuildTranslationStats.mjs';

// Daily Games functions
export { getDailyWordle, submitWordleCompletion } from './dailyGames/wordle.mjs'
export { wordleGenerateCron, wordleGenerateNow } from './dailyGames/wordleGenerate.mjs'
export { getWordleUnlimitedWords, submitWordleUnlimitedCompletion } from './dailyGames/wordleUnlimited.mjs'
export { getDailyConnections, submitConnectionsCompletion } from './dailyGames/connections.mjs'
export { connectionsGenerateCron, connectionsGenerateNow } from './dailyGames/connectionsGenerate.mjs'
export { getDailyFlagle, submitFlagleCompletion } from './dailyGames/flagle.mjs'
export { flagleGenerateCron, flagleGenerateNow } from './dailyGames/flagleGenerate.mjs'
export { saveDailyGameProgress } from './dailyGames/dailyGameProgress.mjs'
export { resetDailyGameProgress } from './dailyGames/dailyGameReset.mjs'

// Reports
export { generateRankingsReport } from './api/generateRankingsReport.mjs';

// Discord Bot Dashboard OAuth functions
export { discordAuth } from './api/discordAuth.mjs';
export { getDiscordServers } from './api/getDiscordServers.mjs';
export { getBotConfig } from './api/getBotConfig.mjs';
export { updateBotConfig } from './api/updateBotConfig.mjs';
export { getServerChannels } from './api/getServerChannels.mjs';
export { getServerRoles } from './api/getServerRoles.mjs';
export { createAutoTranslatePair } from './api/createAutoTranslatePair.mjs';
export { botApiProxy } from './api/botApiProxy.mjs';

// Everhomes Functions
export { everhomesIdSighting } from './everhomes/idSighting.mjs';
export { generateInspectionReport, generateEverhomesReportTask } from './everhomes/generateInspectionReport.mjs';
export {
    syncEverhomesDraft,
    uploadEverhomesDraftPhoto,
    getEverhomesDraft,
    recordEverhomesUploadFailure,
    deleteEverhomesDraft,
} from './everhomes/inspectionDrafts.mjs';
export { sweepStaleEverhomesReports } from './everhomes/reportMaintenance.mjs';
export { resendReport } from './everhomes/resendReport.mjs';
export { getReportActivity } from './everhomes/getReportActivity.mjs';
export { regenerateReport } from './everhomes/regenerateReport.mjs';
export { deleteEverhomesReport } from './everhomes/deleteReport.mjs';
export { getEverhomesStorageUsage } from './everhomes/getStorageUsage.mjs';
export { recordEverhomesToolUsage } from './everhomes/recordToolUsage.mjs';

// MXN.au site administration
export { getSiteAdminOverview } from './siteAdmin/getOverview.mjs';

// X2Vertical
export { fetchTweet } from './x2vertical/fetchTweet.mjs';
export { proxyTweetVideo } from './x2vertical/proxyTweetVideo.mjs';
