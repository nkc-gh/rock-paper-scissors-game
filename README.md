# Rock Paper and Scissor Game

Rock Paper and Scissor Game is a beginner-friendly web game where a player competes against the computer.

It provides an interactive visual interface to make choices, calculates game outcomes in real-time, and tracks live scores.

## Features

- Interactive graphical choices (Rock, Paper, Scissors)
- Computer choice generator with equal probability
- Real-time round outcome display (Win, Lose, Draw)
- Live score tracking for both player and computer
- Dynamic score updates without refreshing the page
- Responsive and clean UI styling

## File structure

```text
Rock Paper and Scissor Game/
├── .github/
│   ├── workflows/
│   │   ├── ci.yml                # CI workflow for static and E2E tests
│   │   └── deploy-pages.yml      # GitHub Pages deployment workflow
│   └── dependabot.yml            # Dependabot configuration
├── src/
│   ├── rock_paper_scissor.html   # Main HTML webpage
│   ├── style.css                 # CSS styles and responsive layout
│   ├── script.js                 # Game logic and score tracking
│   ├── stone.png                 # Rock asset image
│   ├── paper.png                 # Paper asset image
│   └── scissor.png               # Scissor asset image
├── tests/
│   ├── static-check.mjs          # HTML, CSS, JS, and asset checks
│   └── e2e-responsive.mjs        # Headless Chrome gameplay & 15-viewport tests
├── .gitignore                    # Git ignore rules
├── LICENSE                       # Project license
└── README.md                     # Project documentation
```

## How to run

### 1. Play online (Live Website)

Open the live deployment in your browser: [https://nkc-gh.github.io/rock-paper-scissors-game/](https://nkc-gh.github.io/rock-paper-scissors-game/)

### 2. Open directly in a web browser

1. Clone the repository.
2. Double-click `src/rock_paper_scissor.html`, or right-click it and select **Open With** followed by your browser (e.g., Chrome, Firefox, Edge).

### 3. Run using Live Server

1. Install the **Live Server** extension in your IDE.
2. Right-click `src/rock_paper_scissor.html`.
3. Select **Open with Live Server**.

## How to play

Click on any choice (**Rock**, **Paper**, or **Scissors**) to start playing and watch your score update live.

---

<div align="center">

### Thank You

Made by **NKC**.

</div>
