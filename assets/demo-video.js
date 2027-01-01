// The silent demos on How to use: pick the phone or the desktop recording,
// with its own poster, captions and shape, before anything is downloaded.
(function () {
  var tall = window.matchMedia("(max-width: 600px)").matches;
  document.querySelectorAll("video[data-demo]").forEach(function (video) {
    var base = "assets/video/" + video.getAttribute("data-demo") + (tall ? "-tall" : "");
    if (tall) {
      video.width = 1080;
      video.height = 1920;
      video.style.aspectRatio = "9 / 16";
      video.style.maxWidth = "360px";
      video.src = base + ".mp4";
      video.querySelector("track").src = base + ".vtt";
    }
    video.poster = base + "-poster.jpg";
  });
})();
