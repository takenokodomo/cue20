import { CLIP_LENGTH } from './shared.js?v=389605a46c0e';
import { sitePath } from './site-config.js?v=389605a46c0e';

export function createStories({ play, setBookmark, save, visitAuthor }) {
  const dialog = document.querySelector('#story-dialog');
  const rail = document.querySelector('#story-entries');
  const template = document.querySelector('#story-template');
  const progress = document.querySelector('#story-progress');
  const previous = document.querySelector('#story-prev');
  const next = document.querySelector('#story-next');
  const bookmark = document.querySelector('#story-save');
  const author = document.querySelector('#story-author');
  const noteArea = document.querySelector('.story-note-area');
  const playerHost = document.querySelector('#story-player');
  const groups = new Map();
  let playlist = [];
  let index = 0;
  let playback;
  let startTouch;

  function render() {
    const post = playlist[index];
    document.querySelector('#story-name').textContent = post.nickname;
    document.querySelector('#story-avatar').textContent = Array.from(post.nickname)[0];
    author.href = sitePath(`?author=${encodeURIComponent(post.authorId)}`);
    document.querySelector('#story-count').textContent = `${index + 1} / ${playlist.length}`;
    document.querySelector('#story-note').textContent = post.note;
    document.querySelector('#story-track-title').textContent = post.title;
    document.querySelector('#story-track-artist').textContent = post.artist;
    bookmark.dataset.id = post.id;
    setBookmark(bookmark, post.id);
    previous.disabled = index === 0;
    next.disabled = index + 1 >= playlist.length;
    progress.max = CLIP_LENGTH;
    progress.value = 0;
    playback = play(post, {
      host: playerHost,
      onTime(time) {
        if (Number.isFinite(time)) progress.value = Math.max(0, Math.min(CLIP_LENGTH, time - post.start));
      },
    });
  }

  function move(delta) {
    const target = index + delta;
    if (target < 0 || target >= playlist.length) return;
    index = target;
    render();
  }

  function open(key) {
    const first = groups.get(key)[0];
    playlist = [...groups.values()].flat();
    index = playlist.findIndex(post => post.id === first.id);
    if (!dialog.open) dialog.showModal();
    render();
  }

  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  bookmark.addEventListener('click', () => save(playlist[index].id));
  author.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    dialog.close();
    visitAuthor(author.getAttribute('href'));
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    playback?.close();
    playback = null;
    playlist = [];
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') move(-1);
    if (event.key === 'ArrowRight') move(1);
  });
  noteArea.addEventListener('touchstart', event => { startTouch = event.touches[0]; }, { passive: true });
  noteArea.addEventListener('touchend', event => {
    if (!startTouch) return;
    const { clientX, clientY } = event.changedTouches[0];
    const dx = clientX - startTouch.clientX;
    const dy = clientY - startTouch.clientY;
    startTouch = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
  }, { passive: true });

  return {
    clear() {
      if (dialog.open) dialog.close();
      groups.clear();
      rail.replaceChildren();
    },
    add(posts) {
      for (const post of posts) {
        const key = post.authorId;
        const group = groups.get(key);
        if (group) {
          group.push(post);
          continue;
        }
        const button = template.content.firstElementChild.cloneNode(true);
        const label = post.nickname;
        button.dataset.tone = groups.size % 4;
        button.querySelector('.story-label').textContent = label;
        button.querySelector('.story-initial').textContent = Array.from(label)[0];
        button.setAttribute('aria-label', `${label}のストーリーを再生`);
        button.addEventListener('click', () => open(key));
        groups.set(key, [post]);
        rail.append(button);
      }
    },
  };
}
