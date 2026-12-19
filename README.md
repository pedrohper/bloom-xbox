# Bloom para Xbox

App UWP (C#, WinUI 2, WebView2) para o Modo de Desenvolvedor do Xbox. O pacote é montado pelo GitHub Actions.

### Avatares

Os ícones ficam em `BloomAvatars/`: `NN.png` para os números até 17 e `NN.jpg` acima disso. O arquivo opcional `BloomAvatars/avatars.cfg` (JSON UTF-8, até 256 KiB) lista `{"avatars":[{"id":1,"franchise":"Nome"}]}`, com `id` de 1 a 999. Cada franquia com dois ícones ou mais vira uma fileira no seletor, as demais vão para "Outros" e a franquia `Memes` fica por último. Ícone novo não exige recompilar. ↑↓ troca de fileira, ←→ escolhe e LB/RB pula quatro fileiras.

### Arte opcional para Xbox

O Bloom lê `BloomAvatars/Art/index.cfg` no SSD (JSON UTF-8, até 1 MiB). Em `covers`, cada chave é a chave estável da ROM usada nos favoritos. O valor é o número do arquivo WebP, de 1 a 99999, sem zeros à esquerda. Por exemplo, o número 7 indica `Art/7.webp` (até 4 MiB). A ficha mantém a embalagem original. Se faltar a arte quadrada, o aplicativo volta à capa do catálogo.

Em `series`, use o nome exato da franquia e um objeto com as cores `a` e `b` em hexadecimal de seis dígitos e `image` em data URL de WebP. O índice de arte é independente de `Bloom.cfg`. O console não precisa de chave da API nem de internet para exibir as imagens.

Na Home e na Biblioteca, Y abre o teclado. Em uma lista, LB amplia a busca para todos os jogos. Y confirma a pesquisa e B volta uma etapa.
