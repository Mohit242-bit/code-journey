// OUT "my-first-blog-post"
function slug(title) {
  return title.toLowerCase().replace(' ', '-'); // CAUSE
}
console.log(slug('My First Blog Post'));
