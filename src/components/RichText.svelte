<script lang="ts">
  import { marked } from 'marked';
  import DOMPurify from 'dompurify';
  let { text = '' }: { text?: string } = $props();
  let html = $derived(
    DOMPurify.sanitize(marked.parse(text, { async: false, breaks: true }) as string, {
      ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'ul', 'ol', 'li', 'blockquote'],
      ALLOWED_ATTR: [],
    }),
  );
</script>

<div class="rich-text">{@html html}</div>

<style>
  .rich-text {
    overflow-wrap: anywhere;
  }
  .rich-text :global(p) {
    margin: 0 0 1em;
  }
  .rich-text :global(p:last-child) {
    margin-bottom: 0;
  }
  .rich-text :global(ul),
  .rich-text :global(ol) {
    padding-left: 1.3em;
  }
  .rich-text :global(blockquote) {
    margin-left: 0;
    padding-left: 1em;
    border-left: 2px solid currentColor;
  }
</style>
