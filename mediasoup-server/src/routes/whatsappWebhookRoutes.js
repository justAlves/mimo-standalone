const express = require('express');

function createWhatsAppWebhookRouter(context) {
  const router = express.Router();
  const rawJson = express.raw({ type: 'application/json' });

  router.post('/webhooks/whatsapp', rawJson, async (req, res, next) => {
    try {
      const rawBody = req.body;
      const signatureHeader = req.headers['x-mimo-signature'];
      context.webhookVerificationService.verifySignatureOrThrow(rawBody || Buffer.from(''), signatureHeader);

      let parsedBody = {};
      if (rawBody && rawBody.length > 0) {
        try {
          parsedBody = JSON.parse(rawBody.toString('utf8'));
        } catch (_error) {
          parsedBody = {};
        }
      }

      await context.webhookVerificationService.processWebhook(
        parsedBody,
        rawBody || Buffer.from(''),
        signatureHeader,
        { signatureAlreadyVerified: true }
      );
      return res.status(200).json({ ok: true });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = {
  createWhatsAppWebhookRouter,
};
