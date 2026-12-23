// OUT "3"
function tagsOf(post) {
  return post.tags;
}
const posts = [
  { title: 'a', tags: ['x', 'y'] },
  { title: 'b' }, // CAUSE
  { title: 'c', tags: ['z'] },
];
const all = [];
for (const post of posts) all.push(...tagsOf(post));
console.log(all.length);
