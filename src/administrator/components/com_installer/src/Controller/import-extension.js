export function loadExtensionImportPage({ service, documentRef, router, shell, isCurrent } = {}) {
  const link = path => router.link(path);
  const bodyHtml = service ? `<form class="admin-install" data-extension-import>
    <label for="extension-zip">Arquivo ZIP da extensão</label>
    <input id="extension-zip" name="archive" type="file" accept=".zip,application/zip" required>
    <p>Selecione o ZIP de um módulo ou componente MiniJoomla de uma fonte confiável.</p>
    <button class="admin-btn" type="submit">Importar e instalar</button>
    <p data-extension-import-status role="status" aria-live="polite"></p>
  </form>` : '<p>A importação de ZIP está indisponível neste host.</p>';
  return {
    html: shell({ activeKey: 'extensionImport', pageTitle: 'Importar extensão', breadcrumbItems: [
      { label: 'Painel de controle', href: link('/') }, { label: 'Importar extensão' }
    ], bodyHtml, link }),
    bind() {
      const form = documentRef.body.querySelector('[data-extension-import]');
      if (!service || !form) return;
      const input = form.querySelector('[name="archive"]');
      const button = form.querySelector('button[type="submit"]');
      const status = form.querySelector('[data-extension-import-status]');
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const file = input.files?.[0];
        if (!file || button.disabled || !isCurrent()) return;
        if (!/\.zip$/i.test(file.name) || file.size > 20 * 1024 * 1024) {
          status.textContent = 'Selecione um arquivo ZIP de até 20 MiB.';
          return;
        }
        button.disabled = true;
        input.disabled = true;
        status.textContent = 'Verificando e instalando a extensão…';
        try {
          const result = await service.install(new Uint8Array(await file.arrayBuffer()), { isCurrent });
          if (!isCurrent()) return;
          status.textContent = result.existing ? `${result.row.title} já está instalada.`
            : `${result.row.title} instalada. Você pode habilitá-la na lista de extensões.`;
          form.reset();
        } catch (error) {
          if (isCurrent()) status.textContent = error.message || 'A importação falhou.';
        } finally { button.disabled = false; input.disabled = false; }
      });
    }
  };
}
