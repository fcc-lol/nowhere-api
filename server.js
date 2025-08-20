import express from 'express';

const app = express();
const port = 3112;

app.get('/', (req, res) => {
  res.send('Nowhere API');
});

app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});

