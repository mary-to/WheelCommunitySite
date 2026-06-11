export function checkPublishKey(req) {
  const key = req.headers['x-publish-key'];
  return Boolean(key) && Boolean(process.env.PUBLISH_KEY) && key === process.env.PUBLISH_KEY;
}
