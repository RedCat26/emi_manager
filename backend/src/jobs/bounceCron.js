const cron = require('node-cron');
const { processOverdueBounceCharges } = require('../services/autoBounceService');

let scheduledTask = null;

function startBounceCron() {
  if (scheduledTask) return scheduledTask;

  // Run daily at 00:15 AM IST independently of frontend being open
  scheduledTask = cron.schedule(
    '15 0 * * *',
    async () => {
      try {
        const res = await processOverdueBounceCharges({ triggerSource: 'daily-cron' });
        console.log(
          `[bounce-cron] Completed daily run (${res.asOfDate}): created=${res.chargesCreated}, amount=${res.totalNewChargeAmount}, skipped=${res.skippedDuplicates}`
        );
      } catch (err) {
        console.error('[bounce-cron] Daily run failed:', err.message);
      }
    },
    { timezone: 'Asia/Kolkata' }
  );

  // Safe idempotent catch-up run 8 seconds after server boot
  setTimeout(() => {
    processOverdueBounceCharges({ triggerSource: 'startup-catchup' })
      .then((res) => {
        console.log(
          `[bounce-cron] Startup catch-up (${res.asOfDate}): created=${res.chargesCreated}, amount=${res.totalNewChargeAmount}, skipped=${res.skippedDuplicates}`
        );
      })
      .catch((err) => {
        console.warn('[bounce-cron] Startup catch-up skipped:', err.message);
      });
  }, 8000).unref();

  console.log('[bounce-cron] Scheduled daily automatic bounce check at 00:15 IST');
  return scheduledTask;
}

module.exports = { startBounceCron };
