<script>
  import 'wired-elements';
  import ky from 'ky';

  // Ссылка на скрытый инпут и реактивное состояние для имени файла
  let fileInput = $state();
  let fileDetails = $state('Файл не выбран');

  function handleFileChange(event) {
    const files = event.target.files;
    if (files && files.length > 0) {
      const fileName = files[0].name;

      const formData = new FormData();
      formData.append('file', files[0]);
      fileDetails = `загружаю файл ${fileName}`

      ky.post(`api/images`, { body: formData }).then(() => {
        fileDetails = `Файл загружен успешно: ${fileName}`
      }).catch(() => {
        fileDetails = `Ошибка загрузки файла ${fileName}`
      });
    }
  }

  const uploadFile = () => {
    fileInput.click();
  };
</script>

<div class="upload-container">
  <!-- Скрытый стандартный инпут -->
  <input
    type="file"
    bind:this={fileInput}
    onchange={handleFileChange}
    style="display: none;"
    accept="image/*"
  />

  <wired-button onclick={uploadFile}>
    Выбрать файл
  </wired-button>

  <!-- Отображение имени выбранного файла -->
  <span>{fileDetails}</span>
</div>

<style>
  .upload-container {
    display: flex;
    align-items: center;
    gap: 12px;
  }
</style>
