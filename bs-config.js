// Settings for the local dev server (see dev.cmd). Folder listings are on so the app can find
// the templates, which would also replace the home page with a listing without this rewrite.
module.exports = {
  middleware: [
    (req, res, next) => {
      req.url = req.url.replace(/^\/(?=\?|$)/, "/index.html");
      next();
    },
  ],
};
