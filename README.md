# brunostrapazzon.github.io

Portfólio de Bruno Strapazzon: automação e IA aplicada, em português e inglês.
Site: <https://brunostrapazzon.dev>

## Como o site funciona

A página inicial é uma cena 3D contínua, guiada pela rolagem. O conteúdo é HTML comum por cima dela,
então o site se lê completo sem WebGL, com leitor de tela ou com movimento reduzido.

1. **Introdução.** Antes de tudo, só o rosto, grande no meio da tela, e o nome embaixo, os dois formados por
   pontos que chegam de todas as direções. Enquanto espera, o rosto vira para olhar o mouse, e os pontos por
   onde o mouse passa acendem e giram de leve em volta dele. A página espera ali até a primeira rolagem (ou tecla); então os
   pontos saem do rosto grande e do nome e voam até o lugar do holograma, à direita, e a abertura aparece.
   Não há introdução com movimento reduzido, ao voltar pelo navegador ou ao abrir um link para uma seção.
2. **Abertura.** O rosto em holograma, feito de cerca de 32 mil pontos, acompanha o ponteiro.
   No tema claro ele e o nome são impressos como retícula, em tons de cinza: pontos do mesmo tipo, maiores e mais escuros onde a foto é escura.
   Na rolagem, o rosto se solta em pontos, sempre de frente, e a placa-mãe nasce deles: antes não há nada, e cada parte se forma
   onde os pontos pousam, primeiro como pontinhos azuis, depois sólida, subindo da placa. Os primeiros pontos
   pousam no centro e os últimos na borda, então a placa cresce do centro para fora, quarteirão por quarteirão.
3. **A placa-mãe, de cima.** A câmera sobe enquanto a borda termina de se formar e mostra a placa inteira, em pé, sobre o
   fundo do gabinete: o soquete do processador no alto com a fase de energia em volta (dissipadores aletados e indutores),
   quatro slots de memória com dois pentes, o painel de I/O com as portas para fora da borda, slots PCIe e a bateria,
   o dissipador do chipset, dois slots M.2, o conector de energia de 24 pinos e as portas SATA.
4. **A placa como cidade.** Ao descer, a placa vira uma cidade planejada: uma avenida central vai da borda da frente até o
   processador, com ruas paralelas e transversais numa grade regular, e os quarteirões dos dois lados são espelhados.
   Os chips são prédios baixos com algumas janelas acesas, e feixes de trilhas paralelas ligam cada um ao processador, com
   pontos de luz correndo como dados. Nada se atravessa: a planta inteira está em números em `src/scripts/xp/plan.ts`.
5. **Os projetos.** Cada projeto é um bairro à beira da avenida; os lotes vazios esperam os próximos. A câmera vai de um
   projeto ao outro pelas ruas: sobe a avenida, contorna o quarteirão do segundo projeto e volta (no celular, segue reto pela
   avenida). Em cada projeto que tem página ela para de frente para ele, enquanto o caminho dele até o processador acende; dá para clicar no bairro e a câmera mergulha nele antes de abrir a página do projeto.
   No fim ela levanta voo da avenida, de costas, até a placa inteira e todos os bairros caberem na tela.
6. **O resto da página.** A câmera segue uma curva Catmull-Rom pelas seções: a placa vista do alto (na lista
   de projetos, apontar para um projeto deixa o vidro fosco e leva a câmera devagar até o bairro dele),
   três processadores ("Como eu trabalho"), um barramento que acende a cada marco ("Até aqui")
   e o processador no soquete. No contato a placa se apaga e o rosto se forma de novo no ar, em pontos e de frente.
7. **Apps no navegador.** O Citizen Assist AI roda a busca original do projeto portada para TypeScript
   (os mesmos resultados do código Python em 35 perguntas de teste); o EV ChargeOps tem um simulador com
   dados inventados; o NetDoctor mostra as regras passo a passo; e há um terminal.

## Tecnologia

- [Astro](https://astro.build) gera um site estático; o GitHub Actions publica no GitHub Pages.
- [three.js](https://threejs.org) para a cena, com shaders próprios (holograma, placa, ruas, céu)
  e pós-processamento de brilho.
- O 3D carrega logo depois da primeira pintura, porque a introdução é feita nele; sem introdução (movimento
  reduzido, link para uma seção) ele só carrega no primeiro movimento do visitante ou alguns segundos depois.
  Em celulares a placa é mais leve, e em placas de vídeo fracas a qualidade baixa sozinha.
- Imagens de capa e de compartilhamento são geradas no build (`scripts/generate.mjs`).

## Comandos

```sh
npm ci            # instala as dependências
npm run dev       # servidor de desenvolvimento
npm run build     # confere a planta da cidade, gera as imagens e o site em dist/
npm run preview   # serve o dist/ localmente
npm run check     # só confere a planta da cidade: nada sobreposto, cruzado ou fora de simetria
```

Os pontos do holograma vêm de `public/xp/face.bin`, feito a partir de uma foto de frente (cabeça e ombros
contra uma parede lisa):

```sh
npm i --no-save @huggingface/transformers@3.7.5             # só para o passo seguinte
node scripts/depth-from-photo.mjs foto.jpg profundidade.bin  # profundidade da foto (Depth Anything V2)
node scripts/face-from-photo.mjs foto.jpg --grid 5 --depth profundidade.bin
```

Os pontos ficam numa grade levemente embaralhada, como a retícula de uma foto impressa: cada um tão claro (e tão grande) quanto
a foto é clara ali. A profundidade estimada da foto dá o volume e o contorno. Também dá para usar um
escaneamento 3D no lugar dela (`--scan`, veja o comentário no início do script).

Com um escaneamento da cabeça, o holograma ganha também as laterais e a nuca (`public/xp/face-back.bin`). No Blender,
`head.py` refaz o escaneamento como uma malha fechada e limpa, com os dois lados iguais e na largura da foto, e `export-head.py`
grava o OBJ que o gerador lê (o lugar da cabeça na foto, `--align` e o x de `--center`, fica também no topo de `head.py`; `--jaw`,
o quanto a mandíbula do holograma é mais larga que a da foto, tem de ser o mesmo `JAW` de lá):

```sh
blender -b --factory-startup --python scripts/blender/head.py -- escaneamento.obj mascara.png cabeca.blend
blender -b cabeca.blend --python scripts/blender/export-head.py -- cabeca.obj
node scripts/face-from-photo.mjs foto.jpg --mask mascara.png --scan cabeca.obj --shell cabeca.obj --align cx,cy,sx,sy --center x,z --grid 4.8 --jitter 0.9 --shirt 1.4 --collar linha --detail 2 --hair 0.09
```

`--collar` termina o busto em linha reta logo abaixo da gola, `--shirt` diz quantos dos seus pontos a camisa guarda (acima de 1, quantas vezes mais ela tem; com `--jitter`),
`--detail` a força das mechas e da barba, e `--hair` o quanto o cabelo escuro clareia. O script mostra a distância entre
os pontos: se o `--grid` mudar, ela vai em `SPACING`, em `src/scripts/xp/hologram.ts`.

## Estrutura

- `src/data/` textos em PT e EN e um arquivo por projeto (`src/data/projects/`). Um projeto novo vira um
  bairro novo na placa sozinho, no próximo lote de `slots.ts`; se tiver página, a abertura também para nele.
- `src/components/` página inicial, abertura, linha do tempo, apps e páginas de projeto.
- `src/scripts/xp/` a cena: introdução, placa, peças, ruas, céu, holograma, a formação da placa a partir dos pontos e câmera.
- `src/scripts/apps/` os apps em janelas.

## Créditos

A base de conhecimento do Citizen Assist AI (`public/apps/citizen-base.json`) é da equipe Rota Cidadã
(Bruno Trevizan Strapazzon, Lucas Matheus Laitart e André Luiz Hlatchuk), sob a licença
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), com só os campos usados pelo app.

Fontes: Mona Sans, Inter Tight e Geist Mono, sob a SIL Open Font License (`public/fonts/LICENSE.txt`).

## Direitos

© 2026 Bruno Strapazzon. Todos os direitos reservados. O código está público só para leitura e avaliação;
copiar ou reutilizar o código, os textos, as fotos, o holograma ou a identidade visual exige autorização.
O uso do conteúdo para treinar modelos de IA também não é permitido. Detalhes em [LICENSE](LICENSE).
