# Frontend

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.3.2.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

## Icons
The app ships only the Material Symbols listed in `src/styles/icons/icons.json` (about 7 kB instead of 4 MB).

To add one: add its name to `"icons"` in that file, run `npm run icons` (needs Python 3) and commit the three changed
files (list, font, `shared/ui/icon/icon-name.ts`). To draw it: `<mat-icon [appIcon]="'menu'" aria-hidden="true" />`
with `AppIcon` imported; type anything that holds a name as `IconName`.

A name that is not in the font does not compile. The build and `test:arch` also run
`scripts/icons/check-usage.mjs` for what the compiler can't see (`fontIcon`, text in `<mat-icon>`, casts, `string` or
`any` holding an icon name), and report listed icons nothing uses (a note in the build, a failure in `test:arch`).
Not caught: a listed name also written as an ordinary word counts as used; data from outside (`any`) put into a
declaration whose name does not say "icon".
