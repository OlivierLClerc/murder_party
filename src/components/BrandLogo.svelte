<script lang="ts">
  import logo from '../../images/PKP.png';

  let { kind = 'header' }: { kind?: 'header' | 'login' } = $props();
</script>

<img
  class="brand-logo"
  class:login={kind === 'login'}
  src={logo}
  alt="Pumpkin'Pop"
  width="1774"
  height="887"
  decoding="async"
/>

<style>
  .brand-logo {
    display: block;
    width: 104px;
    max-width: 100%;
    height: auto;
    flex-shrink: 0;
  }

  .brand-logo.login {
    width: 220px;
    margin: 0 auto;
  }

  @media (max-width: 680px) {
    .brand-logo:not(.login) {
      width: 84px;
    }
  }
</style>
