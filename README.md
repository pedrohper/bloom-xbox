# Bloom para Xbox

App UWP (C#, WinUI 2, WebView2) para o Modo de Desenvolvedor do Xbox. O pacote é montado pelo GitHub Actions.

### Arte opcional para Xbox

O Bloom lê `BloomAvatars/Art/index.cfg` no SSD (JSON UTF-8, até 1 MiB). Em `covers`, cada chave é a chave estável da ROM usada nos favoritos. O valor é o número do arquivo WebP, de 1 a 99999, sem zeros à esquerda. Por exemplo, o número 7 indica `Art/7.webp` (até 4 MiB). A ficha mantém a embalagem original. Se faltar a arte quadrada, o aplicativo volta à capa do catálogo.

Em `series`, use o nome exato da franquia e um objeto com as cores `a` e `b` em hexadecimal de seis dígitos e `image` em data URL de WebP. O índice de arte é independente de `Bloom.cfg`. O console não precisa de chave da API nem de internet para exibir as imagens.

Na Home e na Biblioteca, Y abre o teclado. Em uma lista, LB amplia a busca para todos os jogos. Y confirma a pesquisa e B volta uma etapa.
