import Bruno from './Bruno';
import GlobalStyle from '../globalStyles';
import '../i18n';
import Main from './Main';
import ThemeBackgroundImage from 'components/ThemeBackgroundImage';

export default function App() {
  return (
    <div>
      <main>
        <Main>
          <GlobalStyle />
          <Bruno />
          <ThemeBackgroundImage />
        </Main>
      </main>
    </div>
  );
}
