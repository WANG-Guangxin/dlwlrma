/* dlwlrma archive — 网格 / 搜索 / 标签筛选 / lightbox
 *
 * 站点可以被任意域名、任意子路径托管（/ 或 /dlwlrma/），所以：
 *   - 所有站内地址都用相对路径；
 *   - data.json 的位置按当前文档目录推导（兼容无尾斜杠的项目页）；
 *   - 媒体地址是 OneDrive 匿名共享链接，直接来自 data.json。
 */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const nf = new Intl.NumberFormat('zh-CN');
  const fmtDate = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric',
  });
  const fmtDateTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const BROKEN = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="640">' +
    '<rect width="100%" height="100%" fill="#1f1f1f"/>' +
    '<text x="50%" y="50%" fill="#8a8a8a" font-size="20" text-anchor="middle" ' +
    'font-family="system-ui,sans-serif">媒体暂时不可用</text></svg>');

  const ICON = {
    heart: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9A5.6 5.6 0 0 1 12 6.3 5.6 5.6 0 0 1 21.5 12c-2 4.4-9.5 9-9.5 9z"/></svg>',
    comment: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12z"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>',
    stack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="1"/><path d="M16 5.5H6.5a1 1 0 0 0-1 1V16"/></svg>',
  };

  const state = {
    data: null,
    posts: [],
    filtered: [],
    q: '',
    tag: null,
  };

  const els = {
    q: $('#q'),
    grid: $('#grid'),
    empty: $('#empty'),
    loading: $('#loading'),
    resultInfo: $('#resultInfo'),
    chips: $('#chips'),
    tabPosts: $('#tab-posts'),
    tabAbout: $('#tab-about'),
    panelPosts: $('#panel-posts'),
    panelAbout: $('#panel-about'),
    factMedia: $('#factMedia'),
    factImages: $('#factImages'),
    factVideos: $('#factVideos'),
    lb: $('#lb'),
    lbClose: $('#lbClose'),
    lbMedia: $('#lbMedia'),
    lbPrev: $('#lbPrev'),
    lbNext: $('#lbNext'),
    lbCounter: $('#lbCounter'),
    lbDate: $('#lbDate'),
    lbCaption: $('#lbCaption'),
    lbTags: $('#lbTags'),
    lbStats: $('#lbStats'),
    lbLink: $('#lbLink'),
    lbDownload: $('#lbDownload'),
    lbScroll: $('.lb__scroll'),
  };

  let lastTrigger = null;
  const lb = { post: null, index: 0 };

  init();

  /* ---------------------------------------------------------------- paths */

  /** 当前站点目录（永远以 / 结尾），兼容 /dlwlrma 与 /dlwlrma/index.html。 */
  function baseDir() {
    let p = location.pathname;
    if (!p.endsWith('/')) {
      p = /\.[a-z0-9]+$/i.test(p) ? p.replace(/[^/]*$/, '') : p + '/';
    }
    return p;
  }

  function dataUrl() {
    return baseDir() + 'data.json';
  }

  /** data.json 里的媒体地址已经是 OneDrive 绝对链接；留一个字符串兜底。 */
  function mediaUrl(ref) {
    if (!ref) return '';
    if (typeof ref === 'string') return ref;
    return ref.url || '';
  }

  /** OneDrive 偶发 429/网络抖动：失败后带参数重试一次，再失败才用占位图。 */
  function attachFallback(img, src) {
    let retried = false;
    img.addEventListener('error', () => {
      if (!retried) {
        retried = true;
        setTimeout(() => {
          img.src = src + (src.includes('?') ? '&' : '?') + 'retry=1';
        }, 1500);
      } else {
        img.src = BROKEN;
      }
    });
  }

  function imgEl(src, alt) {
    const img = new Image();
    img.src = src;
    img.alt = alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    attachFallback(img, src);
    return img;
  }

  /* ---------------------------------------------------------------- boot */

  async function init() {
    try {
      const res = await fetch(dataUrl(), { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.data = await res.json();
    } catch (err) {
      if (els.loading) els.loading.textContent = `存档数据加载失败：${err.message}`;
      return;
    }
    state.posts = state.data.posts;
    if (els.loading) els.loading.remove();
    fillAbout();
    render();
    bind();
    routeFromHash();
  }

  function fillAbout() {
    const p = state.data.profile;
    els.factMedia.textContent = nf.format(p.media);
    els.factImages.textContent = nf.format(p.images);
    els.factVideos.textContent = nf.format(p.videos);
    for (const item of state.data.tags || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = `#${item.tag} · ${nf.format(item.count)}`;
      b.addEventListener('click', () => {
        state.tag = item.tag;
        state.q = '';
        els.q.value = '';
        switchTab('posts');
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      els.chips.appendChild(b);
    }
  }

  function altText(post) {
    const cap = (post.caption || '').replace(/\s+/g, ' ').trim();
    return cap ? cap.slice(0, 80) : `dlwlrma 的帖子 ${post.code}`;
  }

  function matches(post, q) {
    if (state.tag && !post.tags.includes(state.tag)) return false;
    if (!q) return true;
    return (
      post.caption.toLowerCase().includes(q) ||
      post.code.toLowerCase().includes(q) ||
      post.date.includes(q)
    );
  }

  function render() {
    const q = state.q.trim().toLowerCase();
    state.filtered = state.posts.filter((p) => matches(p, q));

    const frag = document.createDocumentFragment();
    for (const post of state.filtered) {
      const first = post.media[0];
      const hasVideo = post.media.some((m) => m.type === 'video');
      const badges = [
        hasVideo ? ICON.play : '',
        post.media.length > 1 ? ICON.stack : '',
      ].join('');
      const stats = [
        post.likes != null ? `<span>${ICON.heart}${nf.format(post.likes)}</span>` : '',
        post.comments != null ? `<span>${ICON.comment}${nf.format(post.comments)}</span>` : '',
      ].join('');

      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.dataset.code = post.code;
      cell.setAttribute('aria-label', `打开 ${post.code}：${altText(post)}`);
      cell.innerHTML =
        `<img src="${esc(mediaUrl(first.thumb))}" alt="${esc(altText(post))}" ` +
        `width="480" height="640" loading="lazy" decoding="async" referrerpolicy="no-referrer">` +
        (badges ? `<span class="cell__badges">${badges}</span>` : '') +
        (stats ? `<span class="cell__overlay">${stats}</span>` : '');
      frag.appendChild(cell);
    }
    els.grid.replaceChildren(frag);

    // 网格图片加载失败时重试一次，仍失败再换占位图。
    for (const img of els.grid.querySelectorAll('img')) attachFallback(img, img.src);

    els.empty.hidden = state.filtered.length > 0;
    const filtering = Boolean(q || state.tag);
    els.resultInfo.hidden = !filtering;
    if (filtering) {
      const bits = [];
      if (state.tag) bits.push(`#${esc(state.tag)}`);
      if (q) bits.push(`“${esc(state.q.trim())}”`);
      els.resultInfo.innerHTML =
        `<span>${bits.join(' + ')} · ${nf.format(state.filtered.length)} 帖</span>` +
        `<button type="button" id="clearFilter">清除筛选</button>`;
      $('#clearFilter').addEventListener('click', clearFilter);
    }
  }

  function clearFilter() {
    state.q = '';
    state.tag = null;
    els.q.value = '';
    render();
  }

  function switchTab(name) {
    const posts = name === 'posts';
    els.panelPosts.hidden = !posts;
    els.panelAbout.hidden = posts;
    els.tabPosts.classList.toggle('is-active', posts);
    els.tabAbout.classList.toggle('is-active', !posts);
    els.tabPosts.setAttribute('aria-selected', String(posts));
    els.tabAbout.setAttribute('aria-selected', String(!posts));
    history.replaceState(null, '', posts
      ? baseDir() + location.search
      : '#about');
  }

  function openPost(post, mediaIndex = 0) {
    if (!post) return;
    lb.post = post;
    lb.index = mediaIndex;
    lastTrigger = document.activeElement;
    document.body.classList.add('locked');
    els.lb.hidden = false;
    showMedia();
    els.lb.focus({ preventScroll: true });
    history.replaceState(null, '', `#p=${post.code}`);
  }

  function closeLightbox() {
    if (els.lb.hidden) return;
    els.lb.hidden = true;
    document.body.classList.remove('locked');
    els.lbMedia.replaceChildren();
    lb.post = null;
    if (lastTrigger && document.contains(lastTrigger)) {
      lastTrigger.focus({ preventScroll: true });
    }
    lastTrigger = null;
    if (location.hash.startsWith('#p=')) {
      history.replaceState(null, '', baseDir() + location.search);
    }
  }

  function showMedia() {
    const post = lb.post;
    if (!post) return;
    const media = post.media[lb.index];
    const src = mediaUrl(media.src);
    els.lbMedia.replaceChildren();

    if (media.type === 'video') {
      const wrap = document.createElement('div');
      wrap.className = 'lb__video';

      const cover = new Image();
      cover.className = 'lb__video-cover';
      cover.src = mediaUrl(media.thumb);
      cover.alt = altText(post);
      cover.referrerPolicy = 'no-referrer';

      const video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.referrerPolicy = 'no-referrer';
      if (media.w && media.h) {
        // 用真实视频比例定尺寸；3:4 封面只做叠层，不用 poster 属性（会被它撑成 480 宽）。
        video.width = media.w;
        video.height = media.h;
        video.style.aspectRatio = `${media.w} / ${media.h}`;
        if (window.matchMedia('(min-width: 901px)').matches) {
          // 元数据到达前 video 的固有尺寸是 0，先按可用空间算好尺寸，避免弹层闪一下。
          const availW = Math.min(1180, window.innerWidth * 0.94) - 340;
          const availH = window.innerHeight * 0.88;
          const scale = Math.min(availW / media.w, availH / media.h, 1);
          video.style.width = `${Math.round(media.w * scale)}px`;
          video.style.height = `${Math.round(media.h * scale)}px`;
        }
      }
      video.src = src;

      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'lb__video-play';
      play.setAttribute('aria-label', '播放视频');
      play.addEventListener('click', () => { video.play(); });
      video.addEventListener('playing', () => wrap.classList.add('is-playing'), { once: true });
      video.addEventListener('error', () => wrap.classList.add('is-broken'));

      wrap.append(cover, video, play);
      els.lbMedia.appendChild(wrap);
    } else {
      const img = imgEl(src, altText(post));
      img.loading = 'eager';
      els.lbMedia.appendChild(img);
      const next = post.media[lb.index + 1];
      if (next && next.type === 'image') {
        const pre = new Image();
        pre.src = mediaUrl(next.src);
      }
    }

    els.lbCounter.textContent = post.media.length > 1
      ? `${lb.index + 1} / ${post.media.length}` : '';
    els.lbPrev.hidden = els.lbNext.hidden = post.media.length < 2;

    els.lbDate.textContent = post.ts ? fmtDateTime.format(new Date(post.ts * 1000)) : '';
    els.lbCaption.textContent = post.caption || '（原帖没有文案）';
    els.lbCaption.classList.toggle('is-empty', !post.caption);

    els.lbTags.replaceChildren();
    for (const tag of post.tags || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `#${tag}`;
      b.addEventListener('click', () => {
        closeLightbox();
        state.tag = tag;
        state.q = '';
        els.q.value = '';
        switchTab('posts');
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      els.lbTags.appendChild(b);
    }

    const stats = [];
    if (post.likes != null) stats.push(`<div><strong>${nf.format(post.likes)}</strong> 次赞</div>`);
    if (post.comments != null) stats.push(`<div><strong>${nf.format(post.comments)}</strong> 条评论</div>`);
    if (post.views != null) stats.push(`<div><strong>${nf.format(post.views)}</strong> 次播放</div>`);
    els.lbStats.innerHTML = stats.join('');

    els.lbLink.href = post.url;
    if (els.lbDownload) els.lbDownload.href = src;
    els.lbScroll.scrollTop = 0;
  }

  function stepMedia(delta) {
    const post = lb.post;
    if (!post || post.media.length < 2) return;
    lb.index = (lb.index + delta + post.media.length) % post.media.length;
    showMedia();
  }

  function routeFromHash() {
    const hash = decodeURIComponent(location.hash || '');
    if (hash === '#about') {
      switchTab('about');
      return;
    }
    switchTab('posts');
    if (hash.startsWith('#p=')) {
      const code = hash.slice(3);
      const post = state.posts.find((p) => p.code === code);
      if (post) openPost(post);
    }
  }

  function bind() {
    els.tabPosts.addEventListener('click', () => switchTab('posts'));
    els.tabAbout.addEventListener('click', () => switchTab('about'));

    let timer;
    els.q.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.q = els.q.value;
        render();
      }, 120);
    });

    els.grid.addEventListener('click', (e) => {
      const cell = e.target.closest('.cell');
      if (!cell) return;
      const post = state.filtered.find((p) => p.code === cell.dataset.code);
      openPost(post || null);
    });

    els.lbClose.addEventListener('click', closeLightbox);
    els.lbPrev.addEventListener('click', () => stepMedia(-1));
    els.lbNext.addEventListener('click', () => stepMedia(1));
    els.lb.addEventListener('click', (e) => {
      if (e.target === els.lb) closeLightbox();
    });

    document.addEventListener('keydown', (e) => {
      if (els.lb.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepMedia(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepMedia(1); }
    });

    window.addEventListener('hashchange', () => {
      if (els.lb.hidden) routeFromHash();
    });
  }
})();
