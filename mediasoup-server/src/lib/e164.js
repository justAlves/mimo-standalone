const E164_REGEX = /^\+[1-9]\d{7,14}$/;

function isValidE164(value) {
  return E164_REGEX.test(String(value || ''));
}

module.exports = {
  E164_REGEX,
  isValidE164,
};
