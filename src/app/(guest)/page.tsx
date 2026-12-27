import Image from 'next/image';
import Link from 'next/link';
import { getLocale } from '@/shared/i18n/locale.server';
import en from '@/shared/i18n/locales/en/common.json';
import vi from '@/shared/i18n/locales/vi/common.json';
import classes from './landing.module.css';

const copy = { vi: vi.customer.landing, en: en.customer.landing };

export default async function HomePage() {
  const text = copy[await getLocale()];

  return (
    <section className={classes.hero} aria-labelledby="landing-title">
      <div className={classes.copy}>
        <h1 id="landing-title" className={classes.title}>{text.title}</h1>
        <p className={classes.description}>{text.description}</p>
        <div className={classes.actions}>
          <Link href="/menu" className={classes.action}>{text.menuAction}</Link>
          <Link href="/events" className={classes.secondaryAction}>{text.eventsAction}</Link>
        </div>
      </div>
      <figure className={classes.figure}>
        <div className={classes.photo} data-slot="hero" data-alt={text.photoAlt}>
          <Image src="/brand/cafe-interior.webp" alt={text.photoAlt} fill
            sizes="(max-width: 47rem) 100vw, 60vw" fetchPriority="high" loading="eager" />
        </div>
        <figcaption className={classes.credit} data-credits>
          {text.photoCredit}{' '}
          <a href="https://commons.wikimedia.org/wiki/File:Cafe_Interior_with_Coffee.jpg">Kavig624</a>
          {' ('}<a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a>{')'}
        </figcaption>
      </figure>
    </section>
  );
}
